import os
import random
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "tools"))

import pymupdf  # noqa: E402
import credit_spots  # noqa: E402

W, H = 400, 520
WHITE = (255, 255, 255)
DARK = (40, 40, 40)


def make(path, fn):
    """fn(x, y) -> (r, g, b); saved as PNG."""
    buf = bytearray()
    for y in range(H):
        for x in range(W):
            buf += bytes(fn(x, y))
    pix = pymupdf.Pixmap(pymupdf.csRGB, W, H, bytes(buf), False)
    pix.save(path)


class SyntheticTests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()

    def p(self, name):
        return os.path.join(self.d, name)

    def test_all_white_centred(self):
        make(self.p("x.png"), lambda x, y: WHITE)
        r = credit_spots.find_credit_spot(self.p("x.png"))
        self.assertFalse(r["pill"])
        self.assertAlmostEqual(r["x"], 0.5, places=2)
        self.assertGreater(r["y"], 0.94)

    def test_noisy_bottom_is_pill(self):
        rnd = random.Random(1)
        noise = [[(rnd.randint(0, 200),) * 3 for _ in range(W)] for _ in range(H)]
        make(self.p("n.png"), lambda x, y: noise[y][x])
        r = credit_spots.find_credit_spot(self.p("n.png"))
        self.assertEqual(r, {"x": 0.5, "y": 0.975, "pill": True})

    def test_white_run_on_right_half(self):
        make(self.p("r.png"), lambda x, y: WHITE if (x >= 200 or y < 400) else DARK)
        r = credit_spots.find_credit_spot(self.p("r.png"))
        self.assertFalse(r["pill"])
        self.assertAlmostEqual(r["x"], 0.75, places=2)

    def test_thin_band_is_pill(self):
        make(self.p("t.png"), lambda x, y: WHITE if 500 <= y < 503 else DARK)
        self.assertTrue(credit_spots.find_credit_spot(self.p("t.png"))["pill"])

    def test_footer_zone_avoided(self):
        # even printed page -> footer bar on the left: a white run only there is unusable
        make(self.p("p006.png"), lambda x, y: WHITE if (x < 200 or y < 400) else DARK)
        self.assertTrue(credit_spots.find_credit_spot(self.p("p006.png"))["pill"])
        # odd page -> footer on the right: the same left run is fine
        make(self.p("p007.png"), lambda x, y: WHITE if (x < 200 or y < 400) else DARK)
        r = credit_spots.find_credit_spot(self.p("p007.png"))
        self.assertFalse(r["pill"])
        self.assertAlmostEqual(r["x"], 0.25, places=2)


class RealPageTests(unittest.TestCase):
    def img(self, n):
        p = os.path.join(ROOT, "site", "pages", "p%03d.jpg" % n)
        if not os.path.exists(p):
            self.skipTest("page images not rendered")
        return p

    def test_cover_is_pill(self):
        self.assertTrue(credit_spots.find_credit_spot(self.img(0))["pill"])

    def test_p006_white_space_clear_of_footer(self):
        r = credit_spots.find_credit_spot(self.img(6))
        self.assertFalse(r["pill"])
        self.assertGreater(r["x"], 0.5)   # footer bar sits at the left on even pages

    def test_p007_white_space_clear_of_footer(self):
        r = credit_spots.find_credit_spot(self.img(7))
        self.assertFalse(r["pill"])
        self.assertLess(r["x"], 0.5)


class CacheTests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.img = os.path.join(self.d, "p001.png")
        make(self.img, lambda x, y: WHITE)
        self.pages = [{"n": 1, "img": "p001.png"}]
        self.cache = os.path.join(self.d, "c.json")
        self.calls = 0
        self.orig = credit_spots.find_credit_spot

        def counting(*a, **k):
            self.calls += 1
            return self.orig(*a, **k)
        credit_spots.find_credit_spot = counting

    def tearDown(self):
        credit_spots.find_credit_spot = self.orig

    def build(self):
        return credit_spots.build_credit(self.pages, self.d, self.cache)

    def read(self):
        with open(self.cache, "rb") as f:
            return f.read()

    def test_roundtrip_text(self):
        self.assertEqual(self.build()["text"], "Interactive Digital Adaptation by ELENA CARANFIL")
        self.assertEqual(self.calls, 1)

    def test_hit_when_only_mtime_changes_and_no_rewrite(self):
        a = self.build()
        before = self.read()
        st = os.stat(self.cache)
        os.utime(self.img, (1_000_000_000, 1_000_000_000))
        os.utime(self.cache, (1_000_000_000, 1_000_000_000))
        b = self.build()
        self.assertEqual(self.calls, 1)
        self.assertEqual(a, b)
        self.assertEqual(self.read(), before)
        self.assertEqual(int(os.stat(self.cache).st_mtime), 1_000_000_000)  # not rewritten
        self.assertIsNotNone(st)

    def test_miss_when_bytes_change(self):
        self.build()
        make(self.img, lambda x, y: DARK)
        self.build()
        self.assertEqual(self.calls, 2)

    def test_params_change_invalidates_all(self):
        self.build()
        old = credit_spots.FOOTER_ZONE
        credit_spots.FOOTER_ZONE = 0.4
        try:
            self.build()
        finally:
            credit_spots.FOOTER_ZONE = old
        self.assertEqual(self.calls, 2)
        self.assertIn(b'"FOOTER_ZONE": 0.4', self.read())


if __name__ == "__main__":
    unittest.main()
