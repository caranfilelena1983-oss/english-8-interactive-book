"""Build the deploy folder of the teacher library.

Copies the built e-book (site/) into library/public/books/english-8/ (removing the previous copy
first, skipping the e-book's tests and caches), writes the list of the book's activities for the
administrator's panel (library/public/admin-data/english-8.json), then checks the Cloudflare
Pages limits (max 20,000 files, max 25 MiB per file) and prints the file count and total size.

    python -E -P library/build.py          (from the repository root, or anywhere)

The e-book itself is not changed; it keeps working from file:// and tools/serve.py.
"""
import json
import os
import shutil
import sys

LIBRARY = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(LIBRARY)
BOOK_ID = "english-8"

MAX_FILES = 20000
MAX_FILE_BYTES = 25 * 1024 * 1024
SKIP = shutil.ignore_patterns("tests", "__pycache__", "*.pyc", ".DS_Store", "Thumbs.db", "desktop.ini")


def build(site_dir=os.path.join(ROOT, "site"), public_dir=os.path.join(LIBRARY, "public"), book_id=BOOK_ID):
    """Fresh copy of site_dir at public_dir/books/<book_id>; returns that path."""
    if not os.path.isfile(os.path.join(site_dir, "index.html")):
        sys.exit("build.py: %s has no index.html - build the e-book first" % site_dir)
    dest = os.path.join(public_dir, "books", book_id)
    if os.path.exists(dest):
        shutil.rmtree(dest)
    shutil.copytree(site_dir, dest, ignore=SKIP)
    add_host_scripts(os.path.join(dest, "index.html"))
    write_admin_index(site_dir, public_dir, book_id)
    return dest


# What the copied book loads from the teacher site: a sign of life for the "Teachers online"
# counter, and the report of which activities are used (the administrator's panel).
HOST_TAGS = ('<script src="/assets/presence.js" defer></script>',
             '<script src="/assets/track.js" defer></script>')


def add_host_scripts(index_html):
    """One script tag each before </body>. Only the copy is changed - site/ itself stays a plain
    offline book. Running it again adds nothing."""
    with open(index_html, encoding="utf-8", newline="") as f:
        html = f.read()
    missing = [t for t in HOST_TAGS if t not in html]
    if not missing:
        return
    block = chr(10).join(missing)
    at = html.lower().rfind("</body>")
    html = html + block if at < 0 else html[:at] + block + chr(10) + html[at:]
    with open(index_html, "w", encoding="utf-8", newline="") as f:
        f.write(html)


def read_book(site_dir):
    """The BOOK object of site/data/book.js ("window.BOOK = {...};"), or {} when there is none."""
    path = os.path.join(site_dir, "data", "book.js")
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        return json.loads(text[text.index("{"):text.rindex("}") + 1])
    except (OSError, ValueError):
        return {}


def admin_index(book, book_id=BOOK_ID):
    """What the administrator's panel needs to name an activity: every lesson in book order with
    its activities (id, number, page, type, interactive or key only, the instruction) and the
    recordings that belong to no activity (the lesson texts)."""
    lessons = sorted((book.get("lessons") or {}).values(), key=lambda l: (l.get("unit", 0), l.get("lesson", 0)))
    ids = sorted((l.get("id", "") for l in lessons), key=len, reverse=True)
    taken = {a.get("id") for l in lessons for a in l.get("activities") or []}
    texts = {}
    for key, entry in (book.get("audio") or {}).items():
        if entry.get("word") or key in taken:
            continue
        owner = next((i for i in ids if i and key.startswith(i + "-")), None)
        if owner:
            texts.setdefault(owner, []).append({"id": key, "t": entry.get("title") or ""})
    out = []
    for l in lessons:
        pages = l.get("pages") or []
        out.append({
            "id": l.get("id", ""), "unit": l.get("unit", 0), "lesson": l.get("lesson", 0),
            "title": l.get("title", ""), "page": pages[0] if pages else None,
            "ex": [{"id": a.get("id", ""), "n": str(a.get("ex", "")), "p": a.get("page"), "type": a.get("type", ""),
                    "i": 0 if a.get("interactive") is False else 1, "t": (a.get("instruction") or "")[:160]}
                   for a in l.get("activities") or []],
            "audio": sorted(texts.get(l.get("id", ""), []), key=lambda x: x["id"]),
        })
    return {"id": book_id, "lessons": out}


def write_admin_index(site_dir, public_dir, book_id=BOOK_ID):
    """public/admin-data/<book id>.json (served to the signed-in administrator only)."""
    path = os.path.join(public_dir, "admin-data", book_id + ".json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        json.dump(admin_index(read_book(site_dir), book_id), f, ensure_ascii=False, separators=(",", ":"))
    return path


def list_files(public_dir):
    """[(relative path with /, size in bytes)] of every file in the deploy folder."""
    out = []
    for base, dirs, files in os.walk(public_dir):
        dirs.sort()
        for name in sorted(files):
            path = os.path.join(base, name)
            out.append((os.path.relpath(path, public_dir).replace(os.sep, "/"), os.path.getsize(path)))
    return out


def check_limits(files):
    """Human-readable problems with the Cloudflare Pages limits (empty list = fine)."""
    problems = []
    if len(files) > MAX_FILES:
        problems.append("%d files - Cloudflare Pages allows at most %d" % (len(files), MAX_FILES))
    for rel, size in files:
        if size > MAX_FILE_BYTES:
            problems.append("%s is %.1f MiB - Cloudflare Pages allows at most 25 MiB per file" % (rel, size / 1048576))
    return problems


def main():
    public = os.path.join(LIBRARY, "public")
    dest = build(public_dir=public)
    files = list_files(public)
    total = sum(s for _, s in files)
    biggest = max(files, key=lambda f: f[1])
    print("Copied the e-book to %s" % os.path.relpath(dest, ROOT))
    print("Deploy folder: %d files, %.1f MiB total; largest %s (%.2f MiB)"
          % (len(files), total / 1048576, biggest[0], biggest[1] / 1048576))
    problems = check_limits(files)
    for p in problems:
        print("LIMIT: " + p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
