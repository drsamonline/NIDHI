#!/usr/bin/env node
/* nidhi — the optional sync host.
 *
 * A room on your own Wi-Fi, for two devices that both have Nidhi open. No
 * internet, no account, no cloud. Start it on one machine, open the app on both,
 * and point them at this address.
 *
 *   node tools/sync-host.js --port 8787 --pin 4821
 *
 * Then in the app: Sync → http://<this machine's LAN IP>:8787 → the same PIN.
 *
 * What it does: relays messages between the devices in the room. It stores
 * nothing. When you stop it, nothing is left behind and nothing was ever sent
 * anywhere but this machine and the devices on your own network.
 *
 * It is optional on purpose. The app is one file and works with no host at all;
 * this exists for people who want two devices in the same room to stay level.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
"use strict";

const path = require("path");
const os = require("os");
const { createHost } = require(path.join(__dirname, "..", "kits", "lan-host.js"));
const { createFront } = require(path.join(__dirname, "tls-front.js"));

function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach((name) => {
    (ifaces[name] || []).forEach((a) => {
      if (a.family === "IPv4" && !a.internal) out.push({ name, address: a.address });
    });
  });
  return out;
}

function parseArgs(argv) {
  const args = { port: 8787, pin: "", room: "nidhi", history: 50 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--port") args.port = Number(argv[++i]);
    else if (a === "--pin") args.pin = String(argv[++i] || "");
    else if (a === "--room") args.room = String(argv[++i] || "nidhi");
    else if (a === "--history") args.history = Number(argv[++i]);
    else if (a === "--tls") args.tls = true;
    else if (a === "--cert") args.cert = argv[++i];
    else if (a === "--key") args.key = argv[++i];
    else if (a === "--make-cert") args.makeCert = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else {
      console.error(`sync-host: unknown argument ${a}`);
      process.exit(2);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log("usage: node tools/sync-host.js [--port 8787] [--pin 4821] [--room nidhi] [--history 50]");
    return 0;
  }
  if (!Number.isInteger(args.port) || args.port < 0 || args.port > 65535) {
    console.error("sync-host: --port must be a number from 0 to 65535");
    return 2;
  }
  if (args.tls && (!args.cert || !args.key)) {
    console.error("sync-host: --tls needs --cert and --key. Make one with:");
    console.error("  node tools/tls-front.js ~/.nidhi/tls");
    return 2;
  }

  const host = createHost({ room: args.room, app: "nidhi", pin: args.pin, history: args.history });
  let port;
  let front = null;
  try {
    /* The front is always there, TLS or not: it is where the size cap and the rate
       limit live, and a host that answers anything it is asked is not a host that
       should be on a network. The host itself stays on loopback. */
    const inner = await host.listen(0);
    const fs = require("fs");
    front = createFront({
      targetPort: inner,
      key: args.tls ? fs.readFileSync(args.key) : null,
      cert: args.tls ? fs.readFileSync(args.cert) : null
    });
    port = await front.listen(args.port);
  } catch (e) {
    console.error(`sync-host: could not listen on port ${args.port} — ${e.message}`);
    console.error("sync-host: another program may be using it; try --port 8788");
    return 1;
  }

  let relayed = 0;
  host.onMessage(() => { relayed++; });

  const scheme = args.tls ? "https" : "http";
  console.log(`nidhi sync host — room "${args.room}"`);
  console.log(`  local   ${scheme}://localhost:${port}`);
  const addresses = lanAddresses();
  for (const a of addresses) {
    console.log(`  ${a.name.padEnd(7)} ${scheme}://${a.address}:${port}`);
  }
  const lan = addresses.length ? addresses[0].address : null;
  if (!args.pin) {
    console.log("  pin     none — anyone on this network who finds the port can join");
    console.log("          add --pin 4821 (or any number) before you use this anywhere shared");
  } else {
    console.log("  pin     required");
  }
  console.log("");
  console.log("  Open Nidhi on both devices, choose Sync, and enter one of the addresses above.");
  if (args.tls) {
    console.log("  The certificate is self-signed: your browser will warn once. Accept it, and");
    console.log("  the stream is encrypted from there on. It proves nothing about who is hosting.");
  } else {
    console.log("  The app must not be on an https page: a browser blocks a plain-http LAN host");
    console.log("  from an https origin. Serve it from file:// or http://localhost instead.");
    console.log("  Anyone on this network can READ this stream; the PIN only stops them writing.");
    console.log("  Add --tls to encrypt it (see: node tools/tls-front.js ~/.nidhi/tls).");
  }
  console.log("");
  console.log("  A message over 1 MB is refused, and one address may post about twenty times");
  console.log("  in a burst. That stops a runaway loop, not a determined person.");
  console.log("  Nothing is stored. Ctrl+C stops the room and leaves nothing behind.");

  const stop = () => {
    console.log(`\nsync-host: ${relayed} message${relayed === 1 ? "" : "s"} relayed. Stopped.`);
    try { host.close(); } catch (e) {}
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  return new Promise(() => {});   /* run until a signal arrives */
}

main().then((code) => { if (typeof code === "number") process.exit(code); }).catch((e) => {
  console.error("sync-host: " + e.message);
  process.exit(1);
});
