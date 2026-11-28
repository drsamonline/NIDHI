#!/usr/bin/env python3
"""Put a snapshot back — the other half of snapshot.py.

    python3 tools/restore.py --list
    python3 tools/restore.py --latest --to ~/nidhi-restored
    python3 tools/restore.py nidhi-2026-11-28T061843Z.tar.gz --to ./restored

Refuses to write into a directory that already has anything in it, because the
moment you need a restore is the moment you are least able to notice that you
have overwritten something. Prints what it will do, then does exactly that.

PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
"""
import argparse
import os
import sys
import tarfile
import time

DEFAULT_DIR = os.path.expanduser("~/.nidhi/snapshots")


def snapshots(folder):
    if not os.path.isdir(folder):
        return []
    out = []
    for name in os.listdir(folder):
        if not name.endswith(".tar.gz"):
            continue
        full = os.path.join(folder, name)
        out.append((os.path.getmtime(full), full))
    return sorted(out, reverse=True)


def human(seconds):
    return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(seconds))


def main():
    ap = argparse.ArgumentParser(description="Restore a Nidhi snapshot.")
    ap.add_argument("snapshot", nargs="?", help="the .tar.gz to restore")
    ap.add_argument("--from", dest="src", default=DEFAULT_DIR, help="where snapshots live")
    ap.add_argument("--to", dest="dest", required=False, help="where to write the files")
    ap.add_argument("--latest", action="store_true", help="restore the newest one")
    ap.add_argument("--list", action="store_true", help="list what is there and stop")
    ap.add_argument("--force", action="store_true", help="write into a non-empty directory")
    args = ap.parse_args()

    found = snapshots(args.src)

    if args.list:
        if not found:
            print("no snapshots in %s" % args.src)
            return 0
        for mtime, path in found:
            print("%s  %8d bytes  %s" % (human(mtime), os.path.getsize(path), os.path.basename(path)))
        return 0

    if args.latest:
        if not found:
            print("no snapshots in %s" % args.src, file=sys.stderr)
            return 2
        chosen = found[0][1]
    elif args.snapshot:
        chosen = args.snapshot
        if not os.path.isabs(chosen) and not os.path.exists(chosen):
            chosen = os.path.join(args.src, chosen)
    else:
        ap.error("give a snapshot, --latest, or --list")

    if not os.path.exists(chosen):
        print("no such snapshot: %s" % chosen, file=sys.stderr)
        return 2

    dest = args.dest or os.path.join(os.getcwd(), "restored")
    if os.path.exists(dest) and os.listdir(dest) and not args.force:
        print("%s is not empty. Refusing, because a restore is a bad moment to "
              "overwrite something. Use --force if that is what you want." % dest, file=sys.stderr)
        return 1

    os.makedirs(dest, exist_ok=True)
    with tarfile.open(chosen, "r:gz") as tar:
        members = [m for m in tar.getmembers() if m.isfile()]

        # An archive can name a file ../../.ssh/authorized_keys and extractall
        # will write it there. Every member must resolve inside the destination.
        root = os.path.realpath(dest)
        for m in members:
            target = os.path.realpath(os.path.join(root, m.name))
            if target != root and not target.startswith(root + os.sep):
                print("refusing: %s points outside the destination" % m.name, file=sys.stderr)
                return 1
            if os.path.isabs(m.name) or m.name.startswith(".."):
                print("refusing: %s is not a relative path" % m.name, file=sys.stderr)
                return 1

        names = [m.name for m in members]
        for name in names:
            print("  %s" % name)
        try:
            tar.extractall(dest, filter="data")      # Python 3.12+
        except TypeError:
            tar.extractall(dest)                     # 3.9–3.11, after the checks above
    print("\nrestored %d file(s) into %s" % (len(names), dest))
    print("This is a copy. Nothing in your browser has changed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
