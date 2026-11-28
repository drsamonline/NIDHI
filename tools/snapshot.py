#!/usr/bin/env python3
"""Snapshot a vault before anything changes it, and rotate the old ones out.

    python3 tools/snapshot.py [vault] [--keep 20] [--to ~/.nidhi/snapshots]

Writes a timestamped .tar.gz and keeps the newest N. Past N the oldest is deleted
to make room, so the folder never fills — the same rule as drsamonline/backup.

A snapshot is never "full": if the archive cannot be written, the run fails and the
existing snapshots are left alone. Nothing here deletes anything except an old
snapshot it wrote itself, and only after the new one is on disk and verified.
"""
import argparse
import os
import sys
import tarfile
import time


def human(n):
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return "%.1f %s" % (n, unit)
        n /= 1024.0


def write_snapshot(vault, dest_dir, keep):
    vault = os.path.abspath(vault)
    os.makedirs(dest_dir, exist_ok=True)
    stamp = time.strftime("%Y-%m-%dT%H%M%SZ", time.gmtime())
    # two snapshots in the same second must not overwrite each other: a backup
    # that silently replaces the previous backup is not a backup
    name = "nidhi-%s.tar.gz" % stamp
    n = 2
    while os.path.exists(os.path.join(dest_dir, name)):
        name = "nidhi-%s-%d.tar.gz" % (stamp, n)
        n += 1
    out = os.path.join(dest_dir, name)
    tmp = out + ".part"

    with tarfile.open(tmp, "w:gz") as tar:
        tar.add(vault, arcname=os.path.basename(vault.rstrip(os.sep)))

    # verify before it counts as a backup
    with tarfile.open(tmp, "r:gz") as tar:
        members = tar.getmembers()
        if not members:
            os.remove(tmp)
            print("snapshot: the archive is empty — refusing to rotate", file=sys.stderr)
            return 1
    os.replace(tmp, out)
    print("snapshot: %s (%d files, %s)" % (out, len(members), human(os.path.getsize(out))))

    snaps = sorted(f for f in os.listdir(dest_dir) if f.startswith("nidhi-") and f.endswith(".tar.gz"))
    removed = 0
    while len(snaps) > keep:
        old = snaps.pop(0)
        os.remove(os.path.join(dest_dir, old))
        removed += 1
        print("snapshot: rotated out %s" % old)
    print("snapshot: %d kept, %d rotated" % (len(snaps), removed))
    return 0


def main(argv):
    ap = argparse.ArgumentParser(add_help=True)
    ap.add_argument("vault", nargs="?", default=".")
    ap.add_argument("--keep", type=int, default=20)
    ap.add_argument("--to", default=os.path.join(os.path.expanduser("~"), ".nidhi", "snapshots"))
    a = ap.parse_args(argv[1:])
    if not os.path.isdir(a.vault):
        print("snapshot: not a directory: %s" % a.vault, file=sys.stderr)
        return 2
    if a.keep < 1:
        print("snapshot: --keep must be at least 1", file=sys.stderr)
        return 2
    return write_snapshot(a.vault, a.to, a.keep)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
