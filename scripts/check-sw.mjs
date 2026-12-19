/* check-sw.mjs — the offline shell is every file the app can load, and nothing else.
 *
 *   node scripts/check-sw.mjs
 *
 * This app loads its kits at run time, so "what the page references" is not a list of tags in
 * index.html — it is the contents of `kits/` and `play/`. The quiet failure this guards against:
 * a new kit lands in `kits/`, the app works online, and the installed app cannot start offline
 * because the worker never cached it.
 *
 * It does NOT demand that the whole repository be cached. `docs/`, the README card and
 * `PAGES.json` are not the shell, and a check that demanded them would be satisfied by caching a
 * screenshot.
 *
 * Exit 0 the shell and the list agree, 1 they do not.
 */
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const source = readFileSync(join(ROOT, "sw.js"), "utf8");
const m = /const SHELL = \[([\s\S]*?)\];/.exec(source);
if (!m) { console.error("check-sw: sw.js has no SHELL array"); process.exit(1); }
const listed = [...m[1].matchAll(/"([^"]*)"|'([^']*)'/g)].map((x) => x[1] ?? x[2]).map((p) => p.replace(/^\.\//, ""));

/* Directories whose every file must be cached, because the app loads them at run time. */
const WHOLE = ["kits", "play"];

const walk = (dir, out = []) => {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return out;
  for (const name of readdirSync(abs)) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
};

const mustCache = WHOLE.flatMap((d) => walk(d)).filter((f) => !/LICENSE/.test(f));
const uncached = mustCache.filter((f) => !listed.includes(f));
const absent = listed.filter((p) => p && !p.endsWith("/") && !existsSync(join(ROOT, p)));

for (const f of uncached) console.error(`check-sw: ${f} can be loaded and is not cached — the installed app fails offline`);
for (const f of absent) console.error(`check-sw: the worker caches ${f} and there is no such file`);
if (uncached.length || absent.length) {
  console.error(`\n${uncached.length} loadable-but-uncached, ${absent.length} cached-but-absent.`);
  process.exit(1);
}
console.log(`check-sw: ${mustCache.length} loadable file(s) in kits/ and play/, all cached; ${listed.length} listed, all present`);
