#!/usr/bin/env python3
"""Build dist/index.html — one self-contained file with every kit inlined.

Reads index.html, replaces each <link rel="stylesheet"> and <script src> with the
file's contents, and writes the result. Nothing is fetched, minified or rewritten:
the point is that the shipped file has no external requests, not that it is small.

Usage:  python3 tools/build.py [--src play/index.html] [--out dist/index.html]
"""
import argparse
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STYLE_RE = re.compile(r'<link\s+rel="stylesheet"\s+href="([^"?]+)(?:\?[^"]*)?"\s*/?>')
SCRIPT_RE = re.compile(r'<script\s+src="([^"?]+)(?:\?[^"]*)?"></script>')


def read(path, base=None):
    full = os.path.join(base or ROOT, path)
    if not os.path.isfile(full):
        raise SystemExit("build: missing %s" % path)
    with open(full, "r", encoding="utf-8") as fh:
        return fh.read()


def build(out_path, src_html="play/index.html"):
    html = read(src_html)
    base = os.path.join(ROOT, os.path.dirname(src_html))
    inlined = []

    def style_sub(m):
        css = read(m.group(1), base)
        inlined.append(m.group(1))
        return "<style>\n/* %s */\n%s\n</style>" % (m.group(1), css)

    def script_sub(m):
        js = read(m.group(1), base)
        inlined.append(m.group(1))
        # a literal </script> inside a string would end the block early
        js = js.replace("</script>", "<\\/script>")
        return "<script>\n/* %s */\n%s\n</script>" % (m.group(1), js)

    html = STYLE_RE.sub(style_sub, html)
    html = SCRIPT_RE.sub(script_sub, html)

    # One file has no siblings: a manifest, an apple-touch-icon and a service
    # worker all point at things that are not there. Drop the first two; the app
    # skips the third when it finds no manifest.
    html = re.sub(r'\n<link rel="manifest"[^>]*>', "", html)
    html = re.sub(r'\n<link rel="apple-touch-icon"[^>]*>', "", html)

    # The app's brand links back to the landing page at ../ — correct when served
    # from play/, meaningless inside one file that has no parent. Keep the
    # element and its styling, drop the link.
    html = re.sub(r'<a class="brand" href="\.\./"[^>]*>', '<span class="brand">', html)
    html = html.replace('</a>\n    <div class="spacer">', '</span>\n    <div class="spacer">')

    leftovers = re.findall(r'(?:src|href)="(?!https?:|#|data:)([^"]+)"', html)
    if leftovers:
        print("build: WARNING still referencing local files: %s" % ", ".join(sorted(set(leftovers))),
              file=sys.stderr)

    out_full = os.path.join(ROOT, out_path)
    os.makedirs(os.path.dirname(out_full), exist_ok=True)
    with open(out_full, "w", encoding="utf-8") as fh:
        fh.write(html)
    print("build: wrote %s (%d bytes, %d files inlined)" % (out_path, len(html.encode("utf-8")), len(inlined)))
    for f in inlined:
        print("  inlined %s" % f)
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="dist/index.html")
    ap.add_argument("--src", default="play/index.html")
    a = ap.parse_args()
    sys.exit(build(a.out, a.src))
