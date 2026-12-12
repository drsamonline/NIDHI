#!/usr/bin/env bash
# Run every check that can run here, and WRITE the report from the results.
#
#   ./tools/run-tests.sh
#
# Nothing in AUDIT_REPORT.md is typed by hand: the file is overwritten by this
# script, and a claim that no check covers does not go in it.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 2

REPORT="AUDIT_REPORT.md"
STAMP="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
NODE_V="$(node -v 2>/dev/null || echo 'not installed')"
PY_V="$(python3 -V 2>&1 || echo 'not installed')"
OS_V="$(uname -srm)"
PASS=0
FAIL=0
ROWS=()
IDFILE="$(mktemp)"
trap 'rm -f "$IDFILE"' EXIT

run() {                       # run <name> <command...>
  local name="$1"; shift
  local out rc
  out="$("$@" 2>&1)"; rc=$?
  printf '%s\n' "$out" >> "$IDFILE"
  if [ $rc -eq 0 ]; then
    PASS=$((PASS+1))
    local summary
    summary="$(printf '%s\n' "$out" | tail -1 | cut -c1-110)"
    ROWS+=("| $name | pass | \`${summary:-ok}\` |")
    printf '  PASS  %s\n' "$name"
  else
    FAIL=$((FAIL+1))
    local summary
    summary="$(printf '%s\n' "$out" | tail -3 | tr '\n' ' ' | cut -c1-110)"
    ROWS+=("| $name | **FAIL** | \`${summary:-exit $rc}\` |")
    printf '  FAIL  %s\n' "$name"
    printf '%s\n' "$out" | sed 's/^/        /' | tail -12
  fi
}

echo "nidhi — checks"
echo

# 1. syntax
run "js syntax (src)"        bash -c 'node --check src/nidhi.js && node --check src/app.js && node --check src/suggest.js && node --check src/cards.js && node --check src/timeline.js && node --check src/ledger.js && node --check src/sync.js && node --check src/strings.js && node --check src/dates.js && node --check src/exporters.js && node --check src/markdown.js && node --check src/lm.js && node --check src/statement.js && node --check src/ingest.js && node --check src/clinician.js && node --check src/graph.js && node --check tools/tls-front.js && node --check src/ask.js && node --check src/keywrap.js && node --check src/limit.js && node --check tools/sync-host.js'
run "python syntax (tools)"  bash -c 'python3 -m py_compile tools/verify.py tools/snapshot.py tools/build.py && echo compiled'

# 2. the model and the suggester
run "record model tests"     node tests/test-nidhi.js
run "filing suggestion tests" node tests/test-suggest.js
run "module tests (cards, timeline, ledger)" node tests/test-modules.js
run "translation coverage" node tests/test-i18n.js
run "date handling" node tests/test-dates.js
run "export formats" node tests/test-export.js
run "render and highlight" node tests/test-render.js
run "optional model" node tests/test-lm.js
run "statement import" node tests/test-statement.js
run "document import"  node tests/test-ingest.js
run "clinician summary" node tests/test-clinician.js
run "link graph" node tests/test-graph.js
run "tls front" node tests/test-tls.js
run "ask the vault" node tests/test-ask.js
run "key wrapping" node tests/test-keywrap.js
run "host limit" node tests/test-limit.js
run "sync tests (merge, wire, host round trip)" node tests/test-sync.js

# 3. the single-file build
run "single-file build"      python3 tools/build.py --src play/index.html --out dist/index.html
if [ -f dist/index.html ]; then
  if grep -qE '(src|href)="(\.\./|kits/|src/)' dist/index.html; then
    FAIL=$((FAIL+1)); ROWS+=("| dist has no external local refs | **FAIL** | still points at ../, kits/ or src/ |")
    echo "  FAIL  dist has no external local refs"
  else
    PASS=$((PASS+1)); ROWS+=("| dist has no external local refs | pass | \`$(wc -c < dist/index.html) bytes, nothing fetched\` |")
    echo "  PASS  dist has no external local refs"
  fi
  if grep -q 'http://\|https://' dist/index.html; then
    echo "  note  dist mentions an http(s) URL — check it is a comment or a licence link"
  fi
fi

# 4. integrity tooling, against a scratch copy so the repo is untouched
TMP="$(mktemp -d)"
mkdir -p "$TMP/vault"
printf 'one\n' > "$TMP/vault/a.md"
printf 'two\n' > "$TMP/vault/b.md"
python3 tools/verify.py write "$TMP/vault" "$TMP/manifest.json" >/dev/null 2>&1
run "integrity: clean pass"  bash -c "python3 tools/verify.py check '$TMP/vault' '$TMP/manifest.json'"
printf 'two changed\n' > "$TMP/vault/b.md"
run "integrity: detects edit" bash -c "! python3 tools/verify.py check '$TMP/vault' '$TMP/manifest.json'"
rm -f "$TMP/vault/a.md"
run "integrity: detects delete" bash -c "! python3 tools/verify.py check '$TMP/vault' '$TMP/manifest.json'"
printf 'new\n' > "$TMP/vault/c.md"
run "integrity: detects add" bash -c "! python3 tools/verify.py check '$TMP/vault' '$TMP/manifest.json'"

# 5. snapshot rotation
run "snapshot writes and rotates" bash -c "python3 tools/snapshot.py '$TMP/vault' --to '$TMP/snaps' --keep 2 && python3 tools/snapshot.py '$TMP/vault' --to '$TMP/snaps' --keep 2 && python3 tools/snapshot.py '$TMP/vault' --to '$TMP/snaps' --keep 2 && [ \$(ls '$TMP/snaps' | wc -l) -eq 2 ]"
rm -rf "$TMP"

# 5b. the version, and the changelog entry that goes with it
APP_VERSION="$(sed -n 's/.*var BUILD = "\([0-9.]*\)".*/\1/p' src/app.js | head -1)"
FILE_VERSION="$(tr -d ' \n' < VERSION)"
if [ -n "$APP_VERSION" ] && [ "$APP_VERSION" = "$FILE_VERSION" ]; then
  PASS=$((PASS+1)); ROWS+=("| VERSION matches the build stamp | pass | \`$FILE_VERSION\` |")
  echo "  PASS  VERSION matches the build stamp ($FILE_VERSION)"
else
  FAIL=$((FAIL+1)); ROWS+=("| VERSION matches the build stamp | **FAIL** | VERSION says \`$FILE_VERSION\`, app.js says \`$APP_VERSION\` |")
  echo "  FAIL  VERSION matches the build stamp (VERSION=$FILE_VERSION app.js=$APP_VERSION)"
fi

if grep -q "^## \[$FILE_VERSION\]" CHANGELOG.md; then
  PASS=$((PASS+1)); ROWS+=("| CHANGELOG has an entry for this version | pass | \`$FILE_VERSION\` |")
  echo "  PASS  CHANGELOG has an entry for $FILE_VERSION"
else
  FAIL=$((FAIL+1)); ROWS+=("| CHANGELOG has an entry for this version | **FAIL** | no section for \`$FILE_VERSION\` |")
  echo "  FAIL  CHANGELOG has no entry for $FILE_VERSION"
fi

# 5c. an id cited anywhere must exist in the roadmap
MISSING=""
for doc in README.md CLAIMS.md CHANGELOG.md; do
  for id in $(grep -oE '\bR[0-9]{2}[a-z]?\b' "$doc" 2>/dev/null | sort -u); do
    if ! grep -q "\*\*$id " ROADMAP.md; then MISSING="$MISSING $id($doc)"; fi
  done
done
if [ -z "$MISSING" ]; then
  PASS=$((PASS+1)); ROWS+=("| every roadmap id cited in the docs exists | pass | checked README, CLAIMS, CHANGELOG |")
  echo "  PASS  every roadmap id cited in the docs exists"
else
  FAIL=$((FAIL+1)); ROWS+=("| every roadmap id cited in the docs exists | **FAIL** | cited but not in ROADMAP.md:$MISSING |")
  echo "  FAIL  cited but not in ROADMAP.md:$MISSING"
fi

# 5d. an item a commit claims to ship must actually be ticked
#
#     Only a "Shipped:" trailer counts; "Touched:" names partial work and is not
#     checked against the ticks, because an item that is partly done is not ticked. An earlier version of this check read every
#     R-id in the message, which meant a commit listing what *remains* was read as
#     claiming it had shipped — the check failed on its own author.
SHIPPED="$(git log -1 --format=%B 2>/dev/null | grep -i '^shipped:' | grep -oE '\bR[0-9]{2}[a-z]?\b' | sort -u)"
UNSENT=""
for id in $SHIPPED; do
  if ! grep -q "^- \[x\] \*\*$id " ROADMAP.md; then UNSENT="$UNSENT $id"; fi
done

# a release has to say what it shipped
VERSION_NOW="$(tr -d ' \n' < VERSION)"
VERSION_PREV="$(git show HEAD~1:VERSION 2>/dev/null | tr -d ' \n')"
NEEDS_TRAILER=0
if [ -n "$VERSION_PREV" ] && [ "$VERSION_NOW" != "$VERSION_PREV" ]; then NEEDS_TRAILER=1; fi

if [ -n "$UNSENT" ]; then
  FAIL=$((FAIL+1)); ROWS+=("| every item a commit claims is ticked | **FAIL** | claimed but not ticked:$UNSENT |")
  echo "  FAIL  claimed in Shipped: but not ticked in ROADMAP.md:$UNSENT"
elif [ "$NEEDS_TRAILER" = "1" ] && [ -z "$SHIPPED" ]; then
  FAIL=$((FAIL+1)); ROWS+=("| every item a commit claims is ticked | **FAIL** | v$VERSION_NOW changed with no Shipped: line |")
  echo "  FAIL  the version changed but the commit has no Shipped: line"
else
  PASS=$((PASS+1)); ROWS+=("| every item a commit claims is ticked | pass | $(echo $SHIPPED | wc -w) claimed, all ticked |")
  echo "  PASS  every item a commit claims is ticked"
fi

# and a ticked item has to say what was done
UNTOLD=""
for id in $(grep -oE '^- \[x\] \*\*R[0-9]{2}[a-z]?' ROADMAP.md | grep -oE 'R[0-9]{2}[a-z]?'); do
  LINE=$(grep -A8 "^- \[x\] \*\*$id " ROADMAP.md | tr '\n' ' ' | tr -s ' ')
  case "$LINE" in *"done in v"*|*"done in the library"*) : ;; *) UNTOLD="$UNTOLD $id" ;; esac
done
if [ -z "$UNTOLD" ]; then
  PASS=$((PASS+1)); ROWS+=("| every ticked item says when it was done | pass | checked every [x] |")
  echo "  PASS  every ticked item says when it was done"
else
  FAIL=$((FAIL+1)); ROWS+=("| every ticked item says when it was done | **FAIL** | no version:$UNTOLD |")
  echo "  FAIL  ticked without saying when:$UNTOLD"
fi

# 5g. the exported API keeps its documentation (a ratchet: the count may only fall)
if node tools/api-check.js > /tmp/api-check.out 2>&1; then
  PASS=$((PASS+1)); ROWS+=("| every exported function keeps its documentation | pass | $(tail -1 /tmp/api-check.out | head -c 60) |")
  echo "  PASS  the exported API keeps its documentation"
else
  FAIL=$((FAIL+1)); ROWS+=("| every exported function keeps its documentation | **FAIL** | $(grep -m1 'undocumented of' /tmp/api-check.out) |")
  echo "  FAIL  more exported functions lost their documentation:"
  sed -n '2,4p' /tmp/api-check.out | sed 's/^/        /'
fi

# 5f. the screenshots the landing page shows exist
if node tools/shots.js --check >/dev/null 2>&1; then
  PASS=$((PASS+1)); ROWS+=("| the landing page screenshots are present | pass | 4 files |")
  echo "  PASS  the landing page screenshots are present"
else
  FAIL=$((FAIL+1)); ROWS+=("| the landing page screenshots are present | **FAIL** | run: node tools/shots.js |")
  echo "  FAIL  a screenshot is missing (run: node tools/shots.js)"
fi

# 5e. the Makefile is well formed, and every target calls something that exists
#     (make itself is not installed in the build environment, so this checks the
#      file rather than running it)
MAKE_OK=1
MAKE_WHY=""
if [ ! -f Makefile ]; then MAKE_OK=0; MAKE_WHY="no Makefile";
else
  for target in check browser build serve; do
    if ! grep -q "^$target:" Makefile; then MAKE_OK=0; MAKE_WHY="$MAKE_WHY missing:$target"; fi
    if ! awk -v t="$target:" '$0 ~ "^"t {found=1; next} found && /^\t/ {print; exit}' Makefile | grep -q .; then
      MAKE_OK=0; MAKE_WHY="$MAKE_WHY no-recipe:$target"
    fi
  done
  grep -q "tools/run-tests.sh" Makefile || { MAKE_OK=0; MAKE_WHY="$MAKE_WHY check-does-not-run-the-gate"; }
  grep -q "tools/build.py" Makefile || { MAKE_OK=0; MAKE_WHY="$MAKE_WHY build-does-not-run-the-build"; }
  for f in tools/run-tests.sh tools/build.py tools/e2e.js; do
    [ -f "$f" ] || { MAKE_OK=0; MAKE_WHY="$MAKE_WHY missing-file:$f"; }
  done
fi
if [ "$MAKE_OK" = "1" ]; then
  PASS=$((PASS+1)); ROWS+=("| the Makefile is well formed and calls what exists | pass | check, browser, build, serve |")
  echo "  PASS  the Makefile is well formed and calls what exists"
else
  FAIL=$((FAIL+1)); ROWS+=("| the Makefile is well formed and calls what exists | **FAIL** |$MAKE_WHY |")
  echo "  FAIL  Makefile:$MAKE_WHY"
fi

# 6. claims
# Every id in CLAIMS.md must be an id some suite actually printed, or one this
# runner provides itself (integrity, build, snapshot). A prefix whitelist was not
# enough: it passed an id that no check had ever produced.
if [ -f CLAIMS.md ]; then
  RAN_IDS="$(grep '^ids: ' "$IDFILE" 2>/dev/null | sed 's/^ids: //' | tr ' ' '\n' | grep -v '^$' | sort -u | tr '\n' ' ')"
  RAN_IDS="$RAN_IDS I01 I02 I03 I04 B01 B02 B03 S01"
  MISSING=""
  for id in $(grep -oE '`[A-Z][0-9]{2}[a-z]?`' CLAIMS.md | tr -d '`' | sort -u); do
    case " $RAN_IDS " in
      *" $id "*) ;;
      *) MISSING="$MISSING $id" ;;
    esac
  done
  if [ -n "$MISSING" ]; then
    FAIL=$((FAIL+1)); ROWS+=("| every claim names a check that ran | **FAIL** | no such check:$MISSING |")
    echo "  FAIL  every claim names a check that ran (no such check:$MISSING)"
  else
    COUNT="$(grep -oE '`[A-Z][0-9]{2}[a-z]?`' CLAIMS.md | sort -u | wc -l | tr -d ' ')"
    PASS=$((PASS+1)); ROWS+=("| every claim names a check that ran | pass | \`$COUNT claims, each backed by an id a suite printed\` |")
    echo "  PASS  every claim names a check that ran ($COUNT claims)"
  fi
fi

# ---------- the report, generated ----------
{
  echo "# Audit report"
  echo
  echo "Generated by \`tools/run-tests.sh\` at **$STAMP**. Do not edit this file: it is"
  echo "overwritten on every run. If a check did not run, it is not in the table."
  echo
  echo "- Node: \`$NODE_V\`"
  echo "- Python: \`$PY_V\`"
  echo "- System: \`$OS_V\`"
  echo
  echo "| Check | Result | Last line of output |"
  echo "|---|---|---|"
  for row in "${ROWS[@]}"; do echo "$row"; done
  echo
  echo "**$PASS passed, $FAIL failed.**"
  echo
  echo "## What this report does not cover"
  echo
  echo "- A real browser. The layout, the editor, search, persistence and backlinks were"
  echo "  exercised in a headless Chromium session during development, not by this script."
  echo "- Sealing with Web Crypto. It needs a secure context, so it is not in an offline run."
  echo "- Two devices syncing. lan-kit is not wired in yet."
} > "$REPORT"

# ---------- the checks badge, written from this run ----------
if [ "$FAIL" -eq 0 ]; then BADGE_COLOUR="brightgreen"; else BADGE_COLOUR="critical"; fi

# a machine-readable badge for shields' endpoint, so the number is never typed
mkdir -p docs
python3 - "$PASS" "$FAIL" "$BADGE_COLOUR" <<'JSONEOF'
import json, sys
p, f, colour = sys.argv[1], sys.argv[2], sys.argv[3]
total = int(p) + int(f)
json.dump({"schemaVersion": 1, "label": "checks", "message": "%s/%s" % (p, total), "color": colour},
          open("docs/badge.json", "w", encoding="utf-8"), indent=2)
print("  badge  docs/badge.json -> %s/%s" % (p, total))
JSONEOF

if [ -f README.md ] && grep -q "checks-badge" README.md; then
  python3 - "$PASS" "$FAIL" "$BADGE_COLOUR" <<'PYEOF'
import re, sys
p, f, colour = sys.argv[1], sys.argv[2], sys.argv[3]
total = str(int(p) + int(f))
text = open("README.md", encoding="utf-8").read()
# the endpoint badge reads docs/badge.json, which this run just wrote, so the
# number on the README can never disagree with the report
badge = ('[![checks](https://img.shields.io/endpoint?url='
         'https%3A%2F%2Fdrsamonline.github.io%2FNIDHI%2Fdocs%2Fbadge.json)]'
         '(AUDIT_REPORT.md)')
new, n = re.subn(r"<!-- checks-badge -->.*?<!-- /checks-badge -->",
                 "<!-- checks-badge -->\n" + badge + "\n<!-- /checks-badge -->",
                 text, flags=re.S)
if n:
    open("README.md", "w", encoding="utf-8").write(new)
    print("  badge  README.md checks badge -> %s/%s" % (p, total))
PYEOF
fi

echo
echo "$PASS passed, $FAIL failed — wrote $REPORT"
[ "$FAIL" -eq 0 ] || exit 1
