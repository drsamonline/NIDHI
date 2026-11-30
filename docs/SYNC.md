# Sync

Two devices, one room, on your own Wi-Fi. Optional — the app works with no host
at all.

## Why there is a host

A browser cannot accept an incoming connection. For two devices to exchange
anything without a cloud service, *something* has to be listening, and the only
candidate is one of your own machines. `tools/sync-host.js` is that listener. It
is 120 lines, has no dependencies, and stores nothing.

The alternative — export on one device, import on the other — needs no host and
still works. It is slower and needs a click per conflict, but it is the reason
sync is optional rather than a requirement.

## Running it

```bash
node tools/sync-host.js --pin 4821
```

```
nidhi sync host — room "nidhi"
  local   http://localhost:8787
  wlan0   http://192.168.1.20:8787
  pin     required

  Open Nidhi on both devices, choose Sync, and enter one of the addresses above.
```

Then in the app: **Sync** → address → PIN → **Connect**.

Options: `--port` (default 8787), `--pin`, `--room` (default `nidhi`),
`--history` (messages kept for late joiners, default 50).

Stop it with Ctrl+C. Nothing is left behind and nothing was ever sent anywhere but
your own network.

## The protocol

lan-kit's room, over plain HTTP on the LAN. Server-sent events down, POST up.

```
GET  /events?board=nidhi     text/event-stream; one `hello`, then `message` events
POST /send                   a JSON message, relayed to the room
GET  /health                 {ok, room, app, pin, clients}
```

A message is a Nidhi envelope:

```json
{
  "type": "nidhi/v1",
  "device": "nidhi-k3f9a",
  "sent": "2026-11-28T06:20:00.000Z",
  "count": 6,
  "records": [ … ]
}
```

`readEnvelope()` ignores anything without `type: "nidhi/v1"` and a `records`
array. That is what lets several apps share a room without stepping on each
other, and it is why junk on the wire is dropped rather than guessed at.

## What happens when you connect

1. **Knock.** `NidhiSync.probe()` POSTs a `nidhi/probe` message. A 403 means the
   PIN is wrong and the app says so without joining. No client acts on a probe.
2. **Join.** The SSE stream opens; the host sends `hello`.
3. **Offer.** The joining device broadcasts its whole live vault. The other side
   merges what is new.
4. **Relay.** Every save afterwards broadcasts that one record.
5. **Apply.** Arriving records go through `mergeIncoming()` → `reconcile()` →
   `merge()`, and the result is written with `put()`. The view logs what came in
   and from which device.

`state.applyingRemote` is set while step 5 writes, so an applied record is not
broadcast straight back.

## What the PIN does and does not do

**It gates writing.** Every POST must carry it; without it the host answers 403.

**It does not gate reading.** The `/events` stream is open to anyone who can reach
the host. lan-kit is built that way, and the app says so in the Sync view rather
than implying the room is sealed.

So: use it on a network you trust. If you would not want a stranger on that Wi-Fi
reading your records, do not run the host on that Wi-Fi.

## What sync is not

- **Not conflict-free.** Newest wins per field, tags unioned. Simultaneous edits
  to the same record resolve to the newer text, with the conflict logged.
- **Not encrypted in transit.** Plain HTTP on the LAN. Record-level sealing still
  applies: a sealed record travels as its cipher, so its body is protected
  end-to-end even though the channel is not.
- **Not a backup.** Both devices hold their own copy; a deleted record on one
  arrives as a tombstone on the other. `tools/snapshot.py` is the backup.
- **Not reachable from an https page.** A browser blocks a plain-http LAN host
  from an https origin. Serve the app from `file://` or `http://localhost` on the
  devices that sync.

## The honest summary

Sync here is a convenience for two devices in the same room, not a distributed
system. It has no leader election, no vector clocks, no causal ordering, and no
guarantee about the order messages arrive in. It has one job: make two devices
agree, newest wins, without a server in the cloud.

If you need more than that, the correct answer is a real sync engine, and that is
a different project.

## TLS

The host speaks plain HTTP by default. On a shared network anyone who can reach it
can read the event stream; the PIN stops them writing and does nothing about
reading. `--tls` puts an HTTPS front in front of the same host, so the bytes on the
wire are not readable.

```bash
# make a certificate for this machine's LAN address
node tools/tls-front.js ~/.nidhi/tls 192.168.1.20

# run the host behind it
node tools/sync-host.js --port 8787 --pin 4821 \
    --tls --cert ~/.nidhi/tls/cert.pem --key ~/.nidhi/tls/key.pem
```

The certificate is self-signed, so the browser warns once and you accept it. It
encrypts the stream; it does not prove who is hosting. The front forwards to a host
listening only on 127.0.0.1, so nothing is exposed on plain HTTP while the front is
running.

`tests/test-tls.js` makes a real certificate, starts the real host, connects over
https, posts a message through the front and reads it back off the stream.
