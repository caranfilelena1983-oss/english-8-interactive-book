import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "tools"))

import pymupdf  # noqa: E402
import pdfbook  # noqa: E402

PDF = os.path.join(ROOT, "8 класс - учебник (3).pdf")


class PdfBookTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doc = pymupdf.open(PDF)

    @classmethod
    def tearDownClass(cls):
        cls.doc.close()

    def test_page_mapping(self):
        self.assertEqual(pdfbook.pdf_index(6), 7)
        self.assertEqual(pdfbook.printed(7), 6)

    def test_toc_first_lesson(self):
        pages = {e["title"]: e["page"] for e in pdfbook.load_toc(self.doc)}
        self.assertEqual(
            pages["UNIT 1. Lesson 1. SCHOOL TRADITIONS AROUND THE WORLD"], 6)
        self.assertEqual(pages["TRANSCRIPTS"], 114)

    def test_find_exercise_anchor(self):
        a7 = pdfbook.find_anchor(self.doc, 7, "7.")
        self.assertIsNotNone(a7)
        self.assertLess(a7[0], 0.2)
        self.assertLess(pdfbook.find_anchor(self.doc, 7, "5.")[1],
                        pdfbook.find_anchor(self.doc, 7, "6.")[1])

    def test_find_heading_anchor(self):
        self.assertIsNotNone(
            pdfbook.find_anchor(self.doc, 6, "SCHOOL TRADITIONS"))

    def test_missing_anchor(self):
        self.assertIsNone(pdfbook.find_anchor(self.doc, 6, "99."))


    # ---- coloured (unit-colour) phrase locator ----

    def test_colored_word_in_vocabulary_box(self):
        rects = pdfbook.find_colored_phrase(self.doc, 6, "instil")
        self.assertIsNotNone(rects)
        self.assertEqual(len(rects), 1)
        x0, y0, x1, y1 = rects[0]
        self.assertGreater(x0, 0.6)          # right-hand VOCABULARY FOCUS box, not the black text
        self.assertTrue(0 < y0 < y1 < 1 and x0 < x1 < 1)

    def test_colored_word_ignores_black_occurrence(self):
        # "instil" also appears in black in the reading text: only one coloured match.
        self.assertIsNone(pdfbook.find_colored_phrase(self.doc, 6, "instil", nth=1))

    def test_colored_phrase_two_words(self):
        self.assertTrue(pdfbook.find_colored_phrase(self.doc, 6, "side dish"))

    def test_colored_unknown_is_none(self):
        self.assertIsNone(pdfbook.find_colored_phrase(self.doc, 6, "zzzz"))

    def test_colored_whole_words_and_case(self):
        self.assertIsNone(pdfbook.find_colored_phrase(self.doc, 6, "insti"))
        self.assertTrue(pdfbook.find_colored_phrase(self.doc, 6, "INSTIL"))
        self.assertTrue(pdfbook.find_colored_phrase(self.doc, 6, "  Side   Dish "))

    def test_colored_phrase_inside_longer_span(self):
        # p. 11: one coloured span "with regard to, by nature, for life, ..."
        rects = pdfbook.find_colored_phrase(self.doc, 11, "by nature")
        self.assertEqual(len(rects), 1)
        self.assertGreater(rects[0][0], 134.8 / 566.9 + 0.05)   # starts after "with regard to, "
        self.assertLess(rects[0][2] - rects[0][0], 0.15)

    def test_colored_phrase_across_lines(self):
        # p. 17: "... pushed " ends one line, "down, proven, ..." starts the next.
        rects = pdfbook.find_colored_phrase(self.doc, 17, "pushed down")
        self.assertEqual(len(rects), 2)
        self.assertLess(rects[0][1], rects[1][1])

    def test_colored_adjacent_spans_are_separate_words(self):
        # p. 14: spans "after" | "before" | "as soon as" sit side by side without spaces.
        self.assertTrue(pdfbook.find_colored_phrase(self.doc, 14, "as soon as"))
        self.assertTrue(pdfbook.find_colored_phrase(self.doc, 14, "before"))

    def test_locate_reports_colour(self):
        hit = pdfbook.locate_colored_phrase(self.doc, 6, "instil")
        self.assertEqual(hit["color"], "#814997")
        self.assertEqual(hit["rects"], pdfbook.find_colored_phrase(self.doc, 6, "instil"))

    def test_normalize_phrase(self):
        self.assertEqual(
            pdfbook.normalize_phrase("  It’s \t a \n  go\xa0 "), "It's a go")

    def test_contents_links_cover_toc(self):
        links = pdfbook.find_contents_links(self.doc, pdfbook.load_toc(self.doc))
        first = next(l for l in links if l["label"].startswith("Unit 1 · Lesson 1"))
        self.assertEqual(first["label"], "Unit 1 · Lesson 1 · School Traditions Around the World")
        self.assertEqual((first["page"], first["target"]), (3, 6))
        x0, y0, x1, y1 = first["rect"]
        self.assertTrue(0 < x0 < x1 < 1 and 0 < y0 < y1 < 1)
        self.assertGreater(x1, 0.8)   # covers the G/V/S rows
        lessons = [l for l in links if " · Lesson " in l["label"]]
        tests = [l for l in links if l["label"].endswith("Progress Test")]
        units = [l for l in links if " · " not in l["label"]]
        self.assertEqual((len(units), len(tests)), (6, 6))
        self.assertEqual(len(lessons), 34)
        for pg in (3, 4, 5):   # no two links on a page overlap
            col = sorted((l["rect"] for l in links if l["page"] == pg), key=lambda r: r[1])
            for a, b in zip(col, col[1:]):
                self.assertLessEqual(a[3], b[1] + 1e-9)
        self.assertEqual(next(l for l in units if l["label"] == "Unit 1")["target"], 6)
        q = next(l for l in links if l["label"] == "Unit 3 · Lesson 5 · A Queen's Job Is Never Easy")
        self.assertEqual(q["target"], 53)

    def test_contents_links_fail_on_toc_mismatch(self):
        toc = pdfbook.load_toc(self.doc)
        bad = [dict(t, page=t["page"] + 1) if t["title"].startswith("UNIT 1. Lesson 2") else t
               for t in toc]
        with self.assertRaises(ValueError):
            pdfbook.find_contents_links(self.doc, bad)
        with self.assertRaises(ValueError):
            pdfbook.find_contents_links(self.doc, toc + [
                {"level": 2, "title": "UNIT 9. Lesson 1. X", "page": 200}])

    def test_title_case(self):
        self.assertEqual(pdfbook.contents_title("E-SHOPPING"), "E-Shopping")
        self.assertEqual(pdfbook.contents_title("IN PURSUIT OF HEALTH"), "In Pursuit of Health")
        self.assertEqual(pdfbook.contents_title("CNN NEWS FOR TEENS"), "CNN News for Teens")


if __name__ == "__main__":
    unittest.main()
