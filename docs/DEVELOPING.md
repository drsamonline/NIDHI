# Developing

Everything you need to change Nidhi, and the rules that keep it honest.

## Requirements

Node 18+ and Python 3.9+. That is the whole list — no `npm install`, no bundler,
no package manager of any kind. The browser does the rest.

## The loop

```bash
node tests/test-nidhi.js        # the record model
node tests/test-suggest.js      # filing suggestions
node tests/test-modules.js      # cards, health timeline, ledger
node tests/test-sync.js         # merge rules + a real host round trip
./tools/run-tests.sh            # all of it, and writes AUDIT_REPORT.md
```

While editing, open `play/index.html` — it loads `kits/` and `src/` as separate
files, so a change to `src/app.js` is a refresh away. `python3 -m http.server 8080`
and go to `localhost:8080/play/` if you want sealing to work (a `file://` page is
not a secure context).

## Building the single file

```bash
python3 tools/build.py            # play/index.html -> dist/index.html
```

It inlines every `<link rel="stylesheet">` and `<script src>` it finds, relative to
the source page. It does not minify, transpile or rewrite anything: the point is
that the shipped file makes no external requests, not that it is small. If a local
reference survives the inline, the build warns you.

Never edit `dist/index.html` by hand. It is a build product and will be
overwritten.

## Adding a view

The pattern is the same for every view, and it is four steps:

1. **Write the rules in `src/`** as a pure module — no DOM, no storage, no clock
   unless one is passed in. Export a UMD factory the way the others do, so the
   same file loads in Node and in the browser.
2. **Test it in `tests/`** with ids that no other suite uses. Add the id prefix to
   the `case` in `tools/run-tests.sh` so the claims gate knows about it.
3. **Add the markup** to `play/index.html` as a `<section id="…-view" hidden>`, a
   button in `nav#views`, and the script tag.
4. **Wire it** in `src/app.js`: add the name to `VIEWS`, toggle its `hidden` in
   `switchView()`, and call its render function from `render()`.

If the view needs a kit the fleet already has, vendor it into `kits/` with its
licence and use it. Do not reimplement something that exists — that is the whole
reason this repository is small.

## The claims gate

`CLAIMS.md` lists every public claim next to the check that supports it.
`tools/run-tests.sh` fails if a claim names an id that no suite produces:

```
FAIL  every claim names a check that exists (G07 )
```

That is deliberate. A claim without a passing check is a build failure, not a
documentation problem. If you add a feature, add the claim and the check in the
same commit — or add it to **What is not claimed** and say why.

## House rules

- **No empty `catch`.** Every failure is shown to the person, in a toast or on the
  page, with the message the browser actually gave.
- **No new dependency.** If it cannot be done with the platform and the kits, it
  does not go in.
- **No invented numbers.** No percentages, no totals, no "99.9%". Each suite is
  reported separately with the date it ran, in `AUDIT_REPORT.md`.
- **Pure where it can be.** If a rule needs the DOM to be tested, it is in the
  wrong file.
- **Paths are relative and portable.** No absolute paths, no Windows separators,
  no emoji in filenames.
- **Money is integer paise.** Never a float, not even briefly.
- **A deleted record stays as a tombstone.** Removing it would let a sync peer
  resurrect it.

## Checks that need a browser

`tools/e2e.js` and `tools/e2e-sync.js` drive the real app in headless Chromium.
They are not part of `run-tests.sh`, because that runner must stay
dependency-free. To run them:

```bash
npm i puppeteer-core
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium node tools/e2e.js
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium node tools/e2e-sync.js
```

`e2e.js` covers the records list, search, folders, tags, selection and undo, the
editor, suggestions, the import preview and conflict review, review grading, the
health timeline, the money form, dates, the language switch, the help sheet and
focus handling.

`e2e-sync.js` opens two isolated browser contexts, starts a real host, and checks
that a record created in one arrives in the other and an edit comes back.

`e2e-lm.js` covers the optional model: no draft button while it is off, the
lm-kit demo checkpoint running in the tab, a stubbed local endpoint filling the
title, tags and folder, prose filling nothing, and turning it off again.

`e2e-pwa.js` covers first-run guidance, the manifest and its icons, service-worker
registration, and — the point of all three — that the app opens with the network
switched off.

Screenshots for the landing page are taken the same way; see `docs/shot-*.png`.

## Releasing

1. `./tools/run-tests.sh` — must be green; it rewrites `AUDIT_REPORT.md` and the
   checks badge in `README.md`.
2. `python3 tools/build.py` — rebuild `dist/index.html`.
3. Bump `BUILD` and `BUILT` in `src/app.js` (the stamp in the app's footer) and the
   `?v=` query strings in `play/index.html`, so a stale copy is visible at a
   glance.
4. Commit, tag, push.

## Licence

PolyForm Noncommercial 1.0.0. Vendored kits in `kits/` carry the same licence in
`kits/LICENSE.*`. A contribution is accepted under those terms.
