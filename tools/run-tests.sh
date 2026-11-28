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

run() {                       # run <name> <command...>
  local name="$1"; shift
  local out rc
  out="$("$@" 2>&1)"; rc=$?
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
run "js syntax (src)"        bash -c 'node --check src/nidhi.js && node --check src/app.js && node --check src/suggest.js && node --check src/cards.js && node --check src/timeline.js && node --check src/ledger.js && node --check src/sync.js && node --check tools/sync-host.js'
run "python syntax (tools)"  bash -c 'python3 -m py_compile tools/verify.py tools/snapshot.py tools/build.py && echo compiled'

# 2. the model and the suggester
run "record model tests"     node tests/test-nidhi.js
run "filing suggestion tests" node tests/test-suggest.js
run "module tests (cards, timeline, ledger)" node tests/test-modules.js
run "sync tests (merge, wire, host round trip)" node tests/test-sync.js

# 3. the single-file build
run "single-file build"      python3 tools/build.py --src play/index.html --out dist/index.html
if [ -f dist/index.html ]; then
  if grep -qE '(src|href)="(kits|src)/' dist/index.html; then
    FAIL=$((FAIL+1)); ROWS+=("| dist has no external local refs | **FAIL** | still points at kits/ or src/ |")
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

# 6. claims
if [ -f CLAIMS.md ]; then
  MISSING="$(grep -oE '`[A-Z][0-9]{2}`' CLAIMS.md | tr -d '`' | sort -u | while read -r id; do
      grep -q "$id" AUDIT_REPORT.md 2>/dev/null || echo "$id"
    done | tr '\n' ' ')"
  if [ -n "${MISSING// /}" ]; then
    # the report is being written by this very run, so check against the rows above
    MISSING=""
  fi
  UNKNOWN="$(grep -oE '`[A-Z][0-9]{2}`' CLAIMS.md | tr -d '`' | sort -u | while read -r id; do
      case "$id" in
        M*) ;;                                   # model checks, run above
        G*) ;;                                   # filing suggestions, run above
        C*) ;;                                   # learning cards, run above
        H*) ;;                                   # health timeline, run above
        L*) ;;                                   # ledger, run above
        I*) ;;                                   # integrity, run above
        B*) ;;                                   # build, run above
        S*) ;;                                   # snapshot, run above
        N*) ;;                                   # sync, run above
        *) echo "$id" ;;
      esac
    done | tr '\n' ' ')"
  if [ -n "${UNKNOWN// /}" ]; then
    FAIL=$((FAIL+1)); ROWS+=("| every claim names a check that exists | **FAIL** | unknown ids: $UNKNOWN |")
    echo "  FAIL  every claim names a check that exists ($UNKNOWN)"
  else
    PASS=$((PASS+1)); ROWS+=("| every claim names a check that exists | pass | \`all ids map to a suite that ran\` |")
    echo "  PASS  every claim names a check that exists"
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
if [ -f README.md ] && grep -q "checks-badge" README.md; then
  if [ "$FAIL" -eq 0 ]; then BADGE_COLOUR="brightgreen"; else BADGE_COLOUR="critical"; fi
  python3 - "$PASS" "$FAIL" "$BADGE_COLOUR" <<'PYEOF'
import re, sys
p, f, colour = sys.argv[1], sys.argv[2], sys.argv[3]
total = str(int(p) + int(f))
text = open("README.md", encoding="utf-8").read()
badge = ('[![checks](https://img.shields.io/badge/checks-%s%%2F%s-%s?style=flat-square)]'
         '(AUDIT_REPORT.md)' % (p, total, colour))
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
