/* nidhi — put TLS in front of the sync host.
 *
 * The host speaks plain HTTP, which means anyone on the same Wi-Fi can read the
 * event stream. A PIN stops them writing; nothing stops them reading. This wraps
 * the host in an HTTPS server so the stream is encrypted in transit.
 *
 * It is a front, not a rewrite: the host keeps listening on 127.0.0.1 and this
 * forwards to it, streaming SSE through without buffering it. The kit stays
 * untouched and the plain-HTTP host still works for anyone who does not want this.
 *
 * The certificate is self-signed, which means a browser shows a warning once and
 * you accept it. That warning is honest: nothing here proves the host is who it
 * says. What TLS buys is that the bytes on the Wi-Fi are not readable, which is
 * the actual risk in a café.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
"use strict";

const https = require("https");
const http = require("http");
const fs = require("fs");

/* Everything except hop-by-hop headers, which must not be forwarded. */
const HOP = new Set([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "te", "trailer", "transfer-encoding", "upgrade", "host"
]);

function forward(req, res, targetPort) {
  const headers = {};
  Object.keys(req.headers).forEach((k) => {
    if (!HOP.has(k.toLowerCase())) headers[k] = req.headers[k];
  });
  headers.host = "127.0.0.1:" + targetPort;

  const up = http.request({
    host: "127.0.0.1", port: targetPort, method: req.method, path: req.url, headers
  }, (upRes) => {
    res.writeHead(upRes.statusCode, upRes.headers);
    /* SSE must not be buffered: pipe straight through, and flush each chunk */
    upRes.pipe(res);
  });

  up.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
      res.end("the host behind this front did not answer");
    } else {
      res.end();
    }
  });

  req.pipe(up);
}

/* Make a self-signed certificate with openssl, into `dir`. Returns the paths.
   Kept here rather than shipped: a certificate is only as private as its key, and
   a key in a public repository is not private. */
function makeCert(dir, hostname) {
  const { execFileSync } = require("child_process");
  fs.mkdirSync(dir, { recursive: true });
  const key = require("path").join(dir, "key.pem");
  const cert = require("path").join(dir, "cert.pem");
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", key, "-out", cert, "-days", "365",
    "-subj", "/CN=" + (hostname || "nidhi-sync"),
    "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost" +
      (hostname ? ",IP:" + hostname : "")
  ], { stdio: "ignore" });
  return { key, cert };
}

function createFront(opts) {
  const targetPort = opts.targetPort;
  const server = https.createServer({ key: opts.key, cert: opts.cert }, function (req, res) {
    forward(req, res, targetPort);
  });

  return {
    listen: function (port) {
      return new Promise(function (resolve) {
        server.listen(port || 0, function () { resolve(server.address().port); });
      });
    },
    close: function () {
      return new Promise(function (resolve) { server.close(function () { resolve(); }); });
    }
  };
}

module.exports = { createFront, makeCert };

if (require.main === module) {
  const args = process.argv.slice(2);
  const dir = args[0] || ".";
  const made = makeCert(dir, args[1]);
  console.log("wrote " + made.cert + " and " + made.key);
  console.log("Start the host with: node tools/sync-host.js --tls --cert " + made.cert + " --key " + made.key);
}
