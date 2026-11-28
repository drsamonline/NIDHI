#!/usr/bin/env python3
"""Hash manifest for a Nidhi vault, and the check that reads it.

    python3 tools/verify.py write   [vault]     record a manifest
    python3 tools/verify.py check   [vault]     compare against it
    python3 tools/verify.py list    [vault]     print what the manifest holds

The manifest lives OUTSIDE the vault by default (~/.nidhi/manifest.json), because
a manifest stored inside the thing it measures is part of what it measures.

`check` never repairs, never rewrites and never deletes. It reports added, changed
and missing files and exits 1 if anything differs, so a script can gate on it.

Exit codes: 0 clean, 1 differences found, 2 usage or read error.
"""
import hashlib
import json
import os
import sys
import time

MANIFEST_VERSION = 1
SKIP_DIRS = {".git", "node_modules", "dist", "__pycache__", ".obsidian"}
SKIP_FILES = {".DS_Store", "Thumbs.db"}


def default_manifest(vault):
    return os.path.join(os.path.expanduser("~"), ".nidhi", "manifest.json")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def walk(vault):
    """Every file under the vault, relative and sorted. Deterministic on purpose."""
    out = []
    for base, dirs, files in os.walk(vault):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not d.startswith("."))
        for name in sorted(files):
            if name in SKIP_FILES:
                continue
            full = os.path.join(base, name)
            rel = os.path.relpath(full, vault).replace(os.sep, "/")
            out.append((rel, full))
    return out


def cmd_write(vault, manifest):
    files = walk(vault)
    entries = {}
    for rel, full in files:
        st = os.stat(full)
        entries[rel] = {"sha256": sha256(full), "bytes": st.st_size}
    doc = {
        "format": "nidhi/manifest",
        "version": MANIFEST_VERSION,
        "vault": os.path.abspath(vault),
        "written": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "count": len(entries),
        "files": entries,
    }
    os.makedirs(os.path.dirname(manifest), exist_ok=True)
    tmp = manifest + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, indent=2, sort_keys=True)
    os.replace(tmp, manifest)
    print("manifest: wrote %s (%d files)" % (manifest, len(entries)))
    return 0


def load(manifest):
    if not os.path.isfile(manifest):
        print("manifest: none at %s — run `verify.py write` first" % manifest, file=sys.stderr)
        return None
    with open(manifest, "r", encoding="utf-8") as fh:
        return json.load(fh)


def cmd_check(vault, manifest):
    doc = load(manifest)
    if doc is None:
        return 2
    known = doc.get("files", {})
    now = {}
    for rel, full in walk(vault):
        now[rel] = sha256(full)

    added = sorted(set(now) - set(known))
    missing = sorted(set(known) - set(now))
    changed = sorted(r for r in set(now) & set(known) if now[r] != known[r]["sha256"])

    print("manifest: %s (written %s, %d files)" % (manifest, doc.get("written", "?"), len(known)))
    print("checked : %d files now" % len(now))
    for label, rows in (("changed", changed), ("missing", missing), ("added", added)):
        if rows:
            print("%s: %d" % (label, len(rows)))
            for r in rows:
                if label == "changed":
                    print("  %s\n    was %s\n    now %s" % (r, known[r]["sha256"][:16], now[r][:16]))
                else:
                    print("  %s" % r)
    if added or missing or changed:
        print("RESULT: %d differ" % (len(added) + len(missing) + len(changed)))
        return 1
    print("RESULT: clean — every file matches the manifest")
    return 0


def cmd_list(vault, manifest):
    doc = load(manifest)
    if doc is None:
        return 2
    for rel in sorted(doc.get("files", {})):
        print("%s  %8d  %s" % (doc["files"][rel]["sha256"][:16], doc["files"][rel]["bytes"], rel))
    return 0


def main(argv):
    if len(argv) < 2 or argv[1] not in ("write", "check", "list"):
        print(__doc__)
        return 2
    cmd = argv[1]
    vault = argv[2] if len(argv) > 2 else "."
    manifest = argv[3] if len(argv) > 3 else default_manifest(vault)
    if not os.path.isdir(vault):
        print("verify: not a directory: %s" % vault, file=sys.stderr)
        return 2
    return {"write": cmd_write, "check": cmd_check, "list": cmd_list}[cmd](vault, manifest)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
