# Contributing

Two rules matter here, and everything else is ordinary.

## 1. A claim without a check does not ship

Every public claim about this app sits in [`CLAIMS.md`](CLAIMS.md) next to the id of
the check that supports it. `tools/run-tests.sh` fails when a claim names an id that
no suite printed — so a claim cannot outlive its check, and a check cannot be
described as running when it did not.

If you add a feature:

1. Add the check first, with an id (`M22`, `V08`, `N10`…).
2. Make it print that id — every suite ends with `ids: …` and the gate reads that.
3. Add the row to `CLAIMS.md`.
4. Then write the feature.

Things that are not built go in [`ROADMAP.md`](ROADMAP.md), not in the README, and
never in the passive voice. "There is no OCR" is fine. "OCR is coming" is a claim
about the future that nobody can check.

## 2. The app must work with the feature off

Anything optional — the model, sync, a provider, a key — is off by default, says what
it does before it does it, and leaves the vault completely usable when it is absent.
The tests check this: `tests/test-lm.js` asserts that nothing is sent when the model
is off, and the browser suite asserts that no button appears.

## The loop

```bash
make check     # suites, build, integrity, claims gate
make browser   # the four browser suites
node tools/shots.js   # refresh the landing page screenshots
```

or one at a time:

```bash
node tests/test-nidhi.js     # the record model
node tests/test-suggest.js   # filing suggestions
node tests/test-modules.js   # cards, health timeline, ledger
node tests/test-sync.js      # merge rules + a real host round trip
node tests/test-i18n.js      # translation coverage
node tests/test-dates.js     # date handling
node tests/test-export.js    # markdown, CSV, zip
node tests/test-render.js    # markdown preview and highlighting
node tests/test-lm.js        # the optional model
./tools/run-tests.sh         # all of the above, plus the build and the gate
```

The browser suites need `puppeteer-core` and a Chrome:

```bash
node tools/e2e.js        # the app
node tools/e2e-sync.js   # two devices over a real host
node tools/e2e-pwa.js    # first run, manifest, offline
node tools/e2e-lm.js     # the optional model
```

## Style

- No dependencies in `src/` or `kits/`. If it needs a library, it needs a reason.
- Every user-visible string goes in `src/strings.js`, in all three languages.
  `tests/test-i18n.js` fails on a literal in a display sink.
- Escape before you build HTML. There is no exception to this one.
- A comment explains *why*, not *what*. The code already says what.
- British spelling in prose, whatever the code does.

## Commits

One change per commit, with the reason in the message.

A release commit carries a trailer naming what it finished:

```
Shipped: R63, R65
```

Those ids must be ticked in `ROADMAP.md` or the gate fails. Partial work uses
`Touched:` instead, which is not checked — an item that is half done is not ticked,
and claiming otherwise is how a roadmap stops being true. If a commit fixes a bug, say
what the bug was and how it was found — "found by the browser suite" is the most
useful sentence in a message.
