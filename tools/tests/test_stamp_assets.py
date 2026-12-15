import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
import stamp_assets  # noqa: E402


class StampAssetsTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.dir, "js"))
        with open(os.path.join(self.dir, "js", "a.js"), "w") as f:
            f.write("var a = 1;")

    def test_adds_hash_to_local_script(self):
        out = stamp_assets.stamp('<script src="js/a.js"></script>', self.dir)
        h = stamp_assets.file_hash(os.path.join(self.dir, "js", "a.js"))
        self.assertEqual(out, '<script src="js/a.js?v=%s"></script>' % h)

    def test_replaces_old_hash_and_is_idempotent(self):
        once = stamp_assets.stamp('<script src="js/a.js?v=deadbeef"></script>', self.dir)
        self.assertNotIn("deadbeef", once)
        self.assertEqual(stamp_assets.stamp(once, self.dir), once)

    def test_hash_changes_when_file_changes(self):
        first = stamp_assets.stamp('<script src="js/a.js"></script>', self.dir)
        with open(os.path.join(self.dir, "js", "a.js"), "w") as f:
            f.write("var a = 2;")
        second = stamp_assets.stamp(first, self.dir)
        self.assertNotEqual(first, second)

    def test_leaves_external_and_missing_files_alone(self):
        html = ('<link rel="stylesheet" href="https://x.org/s.css">'
                '<script src="js/missing.js"></script>')
        self.assertEqual(stamp_assets.stamp(html, self.dir), html)


if __name__ == "__main__":
    unittest.main()
