import base64
import os
import re
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "tools"))

import pymupdf  # noqa: E402
import cover_mask  # noqa: E402

COVER = os.path.join(ROOT, "site", "pages", "p000.jpg")


def png_info(data):
    pix = pymupdf.Pixmap(data)
    return pix


class SyntheticTests(unittest.TestCase):
    def test_white_block_on_peach_found_and_stripe_excluded(self):
        W, H = 200, 260
        buf = bytearray()
        for y in range(H):
            for x in range(W):
                if 40 <= x < 160 and 50 <= y < 100:
                    buf += b"\xff\xff\xff"          # the "title"
                elif 120 <= y < 130:
                    buf += b"\xff\xff\xff"          # white stripe outside the search box
                else:
                    buf += bytes((248, 183, 113))    # peach
        d = tempfile.mkdtemp()
        path = os.path.join(d, "c.png")
        pymupdf.Pixmap(pymupdf.csRGB, W, H, bytes(buf), False).save(path)
        res = cover_mask.build_mask(path, search=(0.05, 0.1, 0.95, 0.44), exclude=(), max_w=100)
        x0, y0, x1, y1 = res["rect"]
        self.assertAlmostEqual(x0, 0.2, places=2)
        self.assertAlmostEqual(y0, 50 / H, places=2)
        self.assertAlmostEqual(x1, 0.8, places=2)
        self.assertAlmostEqual(y1, 100 / H, places=2)
        pix = png_info(res["png"])
        self.assertLessEqual(pix.width, 100)
        self.assertTrue(pix.alpha)
        alphas = pix.samples[pix.n - 1::pix.n]
        self.assertGreater(sum(1 for a in alphas if a > 200) / len(alphas), 0.9)


class RealCoverTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.res = cover_mask.build_mask(COVER)

    def test_png_small_enough_and_at_most_800_wide(self):
        self.assertLessEqual(len(self.res["png"]), 60 * 1024)
        self.assertLessEqual(png_info(self.res["png"]).width, 800)

    def test_rect_is_the_title_area(self):
        x0, y0, x1, y1 = self.res["rect"]
        self.assertTrue(0.08 < x0 < 0.15, x0)
        self.assertTrue(0.10 < y0 < 0.14, y0)       # below the authors' names
        self.assertTrue(0.85 < x1 < 0.92, x1)
        self.assertTrue(0.36 < y1 < 0.42, y1)       # g descender; white stripe (~0.436) excluded

    def test_mask_non_empty_and_not_full(self):
        pix = png_info(self.res["png"])
        alphas = pix.samples[pix.n - 1::pix.n]
        solid = sum(1 for a in alphas if a > 200) / len(alphas)
        self.assertTrue(0.25 < solid < 0.8, solid)

    def test_js_output(self):
        js = cover_mask.to_js(self.res)
        m = re.match(r'window\.COVER = \{"titleMask": "data:image/png;base64,([A-Za-z0-9+/=]+)", '
                     r'"titleRect": \[[0-9., ]+\]\};\n$', js.split("\n", 1)[1])
        self.assertIsNotNone(m, js[:200])
        self.assertEqual(base64.b64decode(m.group(1)), self.res["png"])


if __name__ == "__main__":
    unittest.main()
