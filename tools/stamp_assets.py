"""Cache-busting for site/index.html.

Every local <script src="…"> and <link href="…"> gets "?v=<8-char content hash>" of the file it
points to, so a browser that cached an older build (http://localhost or file://) loads the new
files after each rebuild without a hard refresh. Idempotent: an existing ?v=… is replaced, and the
file is rewritten only when something changed.

    python -E -P tools/stamp_assets.py
"""
import hashlib
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ATTR = re.compile(r'(\b(?:src|href)=")([^"?#]+\.(?:js|css))(?:\?v=[0-9a-f]*)?(")')


def file_hash(path):
    with open(path, "rb") as f:
        return hashlib.sha1(f.read()).hexdigest()[:8]


def stamp(html, site_dir):
    """Return html with every local .js/.css reference carrying ?v=<hash of that file>."""
    def repl(m):
        ref = m.group(2)
        if re.match(r"^[a-z]+:", ref) or ref.startswith("//"):
            return m.group(0)  # external URL: leave alone
        path = os.path.join(site_dir, *ref.split("/"))
        if not os.path.exists(path):
            return m.group(0)
        return "%s%s?v=%s%s" % (m.group(1), ref, file_hash(path), m.group(3))
    return ATTR.sub(repl, html)


def main(root=ROOT):
    site = os.path.join(root, "site")
    index = os.path.join(site, "index.html")
    with open(index, encoding="utf-8", newline="") as f:
        old = f.read()
    new = stamp(old, site)
    if new != old:
        with open(index, "w", encoding="utf-8", newline="") as f:
            f.write(new)
        print("stamp_assets: index.html updated")
    else:
        print("stamp_assets: up to date")
    return 0


if __name__ == "__main__":
    sys.exit(main())
