#!/usr/bin/env node
/* nidhi — refresh the landing page's screenshots.
 *
 *   node tools/shots.js            write docs/shot-*.png
 *   node tools/shots.js --check    fail if any is missing
 *
 * The screenshots on the landing page were captured by an ad-hoc script that lived
 * in a shell history. This is that script, committed: it seeds a small vault, opens
 * each view, and captures it at a fixed size so the set stays consistent after a UI
 * change.
 *
 * Needs puppeteer-core and a Chrome, like the browser suites:
 *   PUPPETEER_EXECUTABLE_PATH=/path/to/chrome node tools/shots.js
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
/* puppeteer is required only when actually taking pictures: --check must work on a
   machine with no browser installed, which is exactly where it runs in CI. */

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "docs");
const WIDTH = 1200, HEIGHT = 800;

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm", ".lmk": "application/octet-stream", ".json": "application/json"
};

const SHOTS = [
  { file: "shot-records.png", view: "records" },
  { file: "shot-review.png", view: "review" },
  { file: "shot-health.png", view: "health" },
  { file: "shot-money.png", view: "money" }
];

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split("?")[0]);
      const file = path.join(ROOT, url.endsWith("/") ? url + "index.html" : url);
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end("not found"); return; }
        res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "text/plain" });
        res.end(data);
      });
    });
    srv.listen(0, () => resolve(srv));
  });
}

async function main() {
  const checkOnly = process.argv.includes("--check");

  if (checkOnly) {
    const missing = SHOTS.filter((s) => !fs.existsSync(path.join(OUT, s.file)));
    if (missing.length) {
      console.error("missing: " + missing.map((s) => s.file).join(", "));
      process.exit(1);
    }
    console.log("all " + SHOTS.length + " screenshots are present");
    return;
  }

  const puppeteer = require("puppeteer-core");
  const srv = await serve();
  const port = srv.address().port;
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
    args: ["--no-sandbox", "--disable-gpu"]
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: WIDTH, height: HEIGHT });
    await page.goto(`http://127.0.0.1:${port}/play/index.html`, { waitUntil: "networkidle0" });
    await new Promise((r) => setTimeout(r, 500));

    /* the first-run examples give every view something to show */
    const create = await page.$("#welcome-create");
    if (create) { await create.click(); await new Promise((r) => setTimeout(r, 900)); }

    for (const shot of SHOTS) {
      await page.evaluate((view) => {
        const tab = document.querySelector('[data-view="' + view + '"]');
        if (tab) tab.click();
      }, shot.view);
      await new Promise((r) => setTimeout(r, 500));
      const file = path.join(OUT, shot.file);
      await page.screenshot({ path: file });
      const size = fs.statSync(file).size;
      console.log(`${shot.file}  ${size} bytes`);
    }
  } finally {
    await browser.close();
    srv.close();
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
