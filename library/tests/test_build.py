"""Tests for library/build.py (copy the built e-book into the deploy folder).

    python -E -P -m unittest discover -s library/tests -p "test_*.py"
"""
import filecmp
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
LIBRARY = os.path.dirname(HERE)
ROOT = os.path.dirname(LIBRARY)
sys.path.insert(0, LIBRARY)

import build  # noqa: E402


def write(path, text="x"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


class BuildUnitTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.src = os.path.join(self.tmp.name, "site")
        self.public = os.path.join(self.tmp.name, "public")
        write(os.path.join(self.src, "index.html"), "<!doctype html>book")
        write(os.path.join(self.src, "data", "book.js"), "window.BOOK = {}")
        write(os.path.join(self.src, "pages", "p000.jpg"), "jpg")
        write(os.path.join(self.src, "tests", "a.test.js"), "test")
        write(os.path.join(self.src, "js", "__pycache__", "x.pyc"), "pyc")
        write(os.path.join(self.public, "index.html"), "login page")

    def tearDown(self):
        self.tmp.cleanup()

    def test_copies_book_and_skips_dev_files(self):
        dest = build.build(self.src, self.public)
        self.assertEqual(dest, os.path.join(self.public, "books", "english-8"))
        self.assertTrue(os.path.isfile(os.path.join(dest, "index.html")))
        self.assertTrue(filecmp.cmp(os.path.join(dest, "data", "book.js"), os.path.join(self.src, "data", "book.js"), shallow=False))
        self.assertTrue(os.path.isfile(os.path.join(dest, "pages", "p000.jpg")))
        self.assertFalse(os.path.exists(os.path.join(dest, "tests")))
        self.assertFalse(os.path.exists(os.path.join(dest, "js", "__pycache__")))
        # the rest of the deploy folder is untouched
        with open(os.path.join(self.public, "index.html"), encoding="utf-8") as f:
            self.assertEqual(f.read(), "login page")

    def test_copied_book_loads_the_site_scripts_and_the_source_stays_untouched(self):
        write(os.path.join(self.src, "index.html"), "<!doctype html><body>book</body>")
        dest = build.build(self.src, self.public)
        with open(os.path.join(dest, "index.html"), encoding="utf-8") as f:
            html = f.read()
        for name in ("presence.js", "track.js"):
            self.assertEqual(html.count('<script src="/assets/%s" defer></script>' % name), 1)
            self.assertLess(html.index(name), html.index("</body>"))
        with open(os.path.join(self.src, "index.html"), encoding="utf-8") as f:
            self.assertEqual(f.read(), "<!doctype html><body>book</body>")
        build.add_host_scripts(os.path.join(dest, "index.html"))    # running it again adds nothing
        with open(os.path.join(dest, "index.html"), encoding="utf-8") as f:
            again = f.read()
        self.assertEqual(again.count("presence.js"), 1)
        self.assertEqual(again.count("track.js"), 1)

    def test_writes_the_list_of_activities_for_the_administrator(self):
        book = {
            "lessons": {
                "u1l2": {"id": "u1l2", "unit": 1, "lesson": 2, "title": "Second", "pages": [9, 10], "activities": [
                    {"id": "u1l2-ex1", "ex": 1, "page": 9, "type": "typein", "instruction": "Fill in. " + "x" * 300}]},
                "u1l1": {"id": "u1l1", "unit": 1, "lesson": 1, "title": "First", "pages": [6], "activities": [
                    {"id": "u1l1-ex1", "interactive": False, "ex": 1, "page": 6, "type": "open", "instruction": "Talk."},
                    {"id": "u1l1-ex7", "ex": 7, "page": 8, "type": "choice", "instruction": "Listen and choose."}]},
            },
            "audio": {
                "word-monsoon-uk": {"src": "audio/words/monsoon-uk.mp3", "word": True},
                "u1l1-reading": {"src": "audio/u1l1-reading.mp3", "title": "School Traditions"},
                "u1l1-ex7": {"src": "audio/u1l1-ex7.mp3", "title": "Back to school"},
            },
        }
        write(os.path.join(self.src, "data", "book.js"), "window.BOOK = %s;" % json.dumps(book))
        build.build(self.src, self.public)
        with open(os.path.join(self.public, "admin-data", "english-8.json"), encoding="utf-8") as f:
            index = json.load(f)
        self.assertEqual(index["id"], "english-8")
        self.assertEqual([l["id"] for l in index["lessons"]], ["u1l1", "u1l2"])          # book order
        first, second = index["lessons"]
        self.assertEqual((first["unit"], first["lesson"], first["title"], first["page"]), (1, 1, "First", 6))
        self.assertEqual(first["ex"], [
            {"id": "u1l1-ex1", "n": "1", "p": 6, "type": "open", "i": 0, "t": "Talk."},
            {"id": "u1l1-ex7", "n": "7", "p": 8, "type": "choice", "i": 1, "t": "Listen and choose."}])
        # the lesson text's recording belongs to no activity; a word and an activity's own audio are not listed
        self.assertEqual(first["audio"], [{"id": "u1l1-reading", "t": "School Traditions"}])
        self.assertEqual(second["audio"], [])
        self.assertEqual(len(second["ex"][0]["t"]), 160)

    def test_a_book_without_data_still_builds(self):
        write(os.path.join(self.src, "data", "book.js"), "not a book")
        build.build(self.src, self.public)
        with open(os.path.join(self.public, "admin-data", "english-8.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f), {"id": "english-8", "lessons": []})

    def test_cleans_previous_copy(self):
        stale = os.path.join(self.public, "books", "english-8", "old.js")
        write(stale)
        build.build(self.src, self.public)
        self.assertFalse(os.path.exists(stale))

    def test_refuses_a_site_without_index(self):
        os.remove(os.path.join(self.src, "index.html"))
        with self.assertRaises(SystemExit):
            build.build(self.src, self.public)

    def test_limits_reject_files_over_25_mib(self):
        self.assertEqual(build.check_limits([("a.mp3", 25 * 1024 * 1024)]), [])
        problems = build.check_limits([("big.mp3", 25 * 1024 * 1024 + 1)])
        self.assertEqual(len(problems), 1)
        self.assertIn("big.mp3", problems[0])
        self.assertEqual(len(build.check_limits([("f", 1)] * 20001)), 1)

    def test_stats_count_files_and_bytes(self):
        build.build(self.src, self.public)
        files = build.list_files(self.public)
        rels = sorted(r for r, _ in files)
        self.assertIn("books/english-8/index.html", rels)
        self.assertIn("index.html", rels)
        self.assertEqual(sum(s for _, s in files), sum(os.path.getsize(os.path.join(self.public, *r.split("/"))) for r in rels))


@unittest.skipUnless(os.path.isfile(os.path.join(ROOT, "site", "index.html")), "built e-book not present")
class BuildRealSiteTest(unittest.TestCase):
    def test_real_build(self):
        public = os.path.join(LIBRARY, "public")
        dest = build.build(os.path.join(ROOT, "site"), public)
        self.assertTrue(os.path.isfile(os.path.join(dest, "index.html")))
        self.assertTrue(filecmp.cmp(os.path.join(dest, "data", "book.js"), os.path.join(ROOT, "site", "data", "book.js"), shallow=False))
        self.assertEqual(build.check_limits(build.list_files(public)), [])


if __name__ == "__main__":
    unittest.main()
