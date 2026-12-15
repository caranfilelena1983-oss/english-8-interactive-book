"""Helpers for the textbook PDF: page-number mapping, TOC, text anchors."""
import re

PAGE_OFFSET = 1  # 1-based PDF page number = printed page + 1 (PDF page 1 = printed 0, the cover)

_STRIP = dict.fromkeys(map(ord, "\x07\t\u2009"))


def pdf_index(printed_page: int) -> int:
    return printed_page + PAGE_OFFSET


def printed(pdf_idx: int) -> int:
    return pdf_idx - PAGE_OFFSET


def load_toc(doc) -> list:
    """Bookmarks as {"level", "title", "page"}; page is the printed number."""
    # PyMuPDF toc pages are 1-based PDF page numbers.
    return [
        {"level": level, "title": title, "page": printed(page)}
        for level, title, page in doc.get_toc()
    ]


def _clean(text: str) -> str:
    return text.translate(_STRIP).lstrip()


def find_anchor(doc, printed_page: int, anchor: str):
    """Normalized (x0, y_center) of the first line starting with `anchor`."""
    page = doc[pdf_index(printed_page) - 1]  # doc[] is 0-based
    width, height = page.rect.width, page.rect.height
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            text = _clean("".join(s["text"] for s in line["spans"]))
            if text.startswith(anchor):
                x0, y0, _, y1 = line["bbox"]
                return (x0 / width, (y0 + y1) / 2 / height)
    return None


TAB_FONT = "InkFree"     # the hand-lettered section tabs: Speaking, Reading, Grammar, …
TAB_PAD = (0.034, 0.004, 0.02, 0.004)   # left (to the page edge), top, right, bottom


def find_section_tabs(doc, printed_page: int):
    """Normalized (x0, y0, x1, y1) boxes of the printed section tabs ("Speaking", "Reading",
    "Listening", "Grammar", "Writing", …): white text in the hand-lettered tab font on a purple
    band. The box is padded to cover the band, which runs to the page edge on the left."""
    page = doc[pdf_index(printed_page) - 1]
    width, height = page.rect.width, page.rect.height
    out = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            spans = [s for s in line["spans"] if s["text"].strip()]
            if not spans or not all(TAB_FONT in s["font"] and s["color"] == 0xFFFFFF for s in spans):
                continue
            x0, y0, x1, y1 = line["bbox"]
            box = (round(max(0.0, x0 / width - TAB_PAD[0]), 4), round(y0 / height - TAB_PAD[1], 4),
                   round(min(1.0, x1 / width + TAB_PAD[2]), 4), round(y1 / height + TAB_PAD[3], 4))
            if box not in out:
                out.append(box)
    return out


# ---- words printed in the unit colour (Vocabulary Focus, word boxes, idioms, ...) ----

# Body text, white banner text and the grey labels; every other span colour is a unit colour.
NON_UNIT_COLORS = frozenset({0x000000, 0xFFFFFF, 0x878787, 0x575756, 0x3C3C3B, 0x9D9D9C})

_DROP = "\x03\x07"                          # PDF control glyphs (end-of-entry marks, tabs)
_SPACE = "\t \xa0\n\r"                 # separators printed as tabs / thin spaces
_QUOTES = {"’": "'", "‘": "'", "ʼ": "'"}
_BREAK = "\x00"                             # stands for any non-coloured text: never matches
_GAP = 0.2                                  # gap (× font size) between glyphs read as a space


def _norm_char(ch: str) -> str:
    if ch in _DROP:
        return ""
    if ch in _SPACE or ch.isspace():
        return " "
    return _QUOTES.get(ch, ch)


def normalize_phrase(text: str) -> str:
    """Collapse whitespace, straighten apostrophes, drop PDF control glyphs."""
    return " ".join("".join(_norm_char(c) for c in text).split())


def _colored_stream(page):
    """The page as one string of coloured glyphs plus a parallel list of boxes.

    Non-coloured text becomes a single _BREAK; a new line or a visible gap between glyphs
    becomes one space (so a phrase may run on to the next line). Each entry of `boxes` is
    (bbox, line_no, color) for a glyph, or None for a separator.
    """
    chars, boxes = [], []

    def push_sep(sep):
        if not chars:
            return
        if chars[-1] == _BREAK or (chars[-1] == " " and sep == " "):
            return
        if chars[-1] == " " and sep == _BREAK:
            chars[-1] = _BREAK
            return
        chars.append(sep)
        boxes.append(None)

    line_no = 0
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            line_no += 1
            push_sep(" ")
            prev_x1 = None
            for span in line["spans"]:
                color = span["color"]
                if color in NON_UNIT_COLORS:
                    if any(_norm_char(c["c"]).strip() for c in span["chars"]):
                        push_sep(_BREAK)
                    prev_x1 = None
                    continue
                gap = _GAP * span["size"]
                for c in span["chars"]:
                    ch = _norm_char(c["c"])
                    if not ch:
                        continue
                    if ch == " ":
                        push_sep(" ")
                        prev_x1 = None
                        continue
                    x0, _, x1, _ = c["bbox"]
                    if prev_x1 is not None and x0 - prev_x1 > gap:
                        push_sep(" ")
                    chars.append(ch)
                    boxes.append((c["bbox"], line_no, color))
                    prev_x1 = x1
    return "".join(chars), boxes


def locate_colored_phrase(doc, printed_page: int, text: str, nth: int = 0):
    """Find the nth coloured, whole-word, case-insensitive occurrence of `text`.

    Returns {"rects": [(x0, y0, x1, y1), ...], "color": "#rrggbb"} with rects normalized to
    0–1 of the page (one rect per printed line the phrase covers), or None.
    """
    phrase = normalize_phrase(text)
    if not phrase:
        return None
    page = doc[pdf_index(printed_page) - 1]
    width, height = page.rect.width, page.rect.height
    stream, boxes = _colored_stream(page)
    pattern = re.compile(r"(?<!\w)" + re.escape(phrase).replace(r"\ ", " ") + r"(?!\w)",
                         re.IGNORECASE)
    for i, m in enumerate(pattern.finditer(stream)):
        if i != nth:
            continue
        lines = {}
        color = None
        for b in boxes[m.start():m.end()]:
            if b is None:
                continue
            (x0, y0, x1, y1), ln, col = b
            if color is None:
                color = col
            r = lines.get(ln)
            lines[ln] = (x0, y0, x1, y1) if r is None else (
                min(r[0], x0), min(r[1], y0), max(r[2], x1), max(r[3], y1))
        rects = [(round(r[0] / width, 5), round(r[1] / height, 5),
                  round(r[2] / width, 5), round(r[3] / height, 5))
                 for _, r in sorted(lines.items())]
        return {"rects": rects, "color": "#%06x" % color}
    return None


def find_colored_phrase(doc, printed_page: int, text: str, nth: int = 0):
    """Normalized rects of the nth coloured occurrence of `text`, or None."""
    hit = locate_colored_phrase(doc, printed_page, text, nth)
    return hit["rects"] if hit else None


# ---------------------------------------------------------------- printed contents (pp. 3-5)

CONTENTS_PAGES = (3, 4, 5)
_SMALL = {"a", "an", "the", "of", "in", "on", "at", "to", "for", "and", "or", "by", "with", "vs"}
_ACRONYMS = {"USA", "CNN"}
_CTRL = dict.fromkeys(map(ord, "\x07\x08\t   "), " ")
_PAD = 1.5   # pt around a link rect


def contents_title(upper: str) -> str:
    """'LET’S GET TRAVEL WISE' -> "Let's Get Travel Wise" (small words lower, acronyms kept)."""
    def word(w, first):
        if w in _ACRONYMS:
            return w
        if not first and w.lower() in _SMALL:
            return w.lower()
        return "-".join(p[:1].upper() + p[1:].lower() for p in w.split("-"))
    words = upper.replace("’", "'").split()
    return " ".join(word(w, i == 0) for i, w in enumerate(words))


def _contents_lines(doc):
    """[(page, text, (x0,y0,x1,y1))] in reading order for the contents pages."""
    out = []
    for p in CONTENTS_PAGES:
        for b in doc[p].get_text("dict")["blocks"]:
            for ln in b.get("lines", []):
                text = " ".join("".join(s["text"] for s in ln["spans"]).translate(_CTRL).split())
                if text:
                    out.append((p, text, tuple(ln["bbox"])))
    return out


def _union(rects):
    return (min(r[0] for r in rects), min(r[1] for r in rects),
            max(r[2] for r in rects), max(r[3] for r in rects))


def _expected_toc(toc):
    """{('unit', u): page, ('lesson', u, n): page, ('test', u): page} from the PDF bookmarks."""
    exp = {}
    for t in toc:
        title, page = t["title"], t["page"]
        m = re.fullmatch(r"UNIT (\d+)", title)
        if m:
            exp[("unit", int(m.group(1)))] = page
        m = re.match(r"UNIT (\d+)\. Lesson (\d+)\.", title)
        if m:
            exp[("lesson", int(m.group(1)), int(m.group(2)))] = page
        m = re.fullmatch(r"UNIT (\d+)\. PROGRESS TEST", title, re.I)
        if m:
            exp[("test", int(m.group(1)))] = page
    return exp


def find_contents_links(doc, toc):
    """Clickable boxes over the printed contents: one per unit heading, lesson block (title,
    page number, G/V/S rows) and Progress Test. [{page, rect (0-1), target, label}]; raises
    ValueError unless exactly the bookmarks' units/lessons/tests are linked to their pages."""
    entries = []
    unit = None
    cur = None         # block still collecting right-column rows
    pending = None     # lesson whose title has not reached its page number yet
    pageno = re.compile(r"\d{1,3}")
    last_page = None
    for page, text, bb in _contents_lines(doc):
        if page != last_page:
            cur = pending = None
            last_page = page
        m = re.fullmatch(r"UNIT (\d+)", text)
        if m and bb[0] < 100:
            unit, cur, pending = int(m.group(1)), None, None
            entries.append({"key": ("unit", unit), "page": page, "target": None,
                            "rects": [(bb[0], bb[1], 306.0, bb[3])],
                            "label": f"Unit {unit}", "title": None})
            continue
        m = re.match(r"Lesson (\d+)\s*(.*)", text)
        if m and bb[0] < 100 and unit is not None:
            n = int(m.group(1))
            cur = pending = {"key": ("lesson", unit, n), "page": page, "rects": [bb],
                             "target": None, "title": [m.group(2)], "label": None,
                             "unit": unit, "n": n}
            entries.append(cur)
            continue
        if text == "Progress Test" and unit is not None:
            cur = None
            pending = {"key": ("test", unit), "page": page, "rects": [bb], "target": None,
                       "title": None, "label": f"Unit {unit} · Progress Test"}
            entries.append(pending)
            continue
        if pending is not None and bb[0] < 280 and not pageno.fullmatch(text):
            pending["rects"].append(bb)               # wrapped title line
            if pending["title"] is not None:
                pending["title"].append(text)
            continue
        if pending is not None and 280 <= bb[0] < 310 and pageno.fullmatch(text):
            pending["rects"].append(bb)
            pending["target"] = int(text)
            pending = None
            continue
        if cur is not None and bb[0] >= 320 and "GRAMMAR" not in text and "SPEAKING" not in text:
            cur["rects"].append(bb)                   # G / V / S row (or its wrapped line)
    seen = {}
    for e in entries:
        if e["key"][0] != "unit" and e["target"] is None:
            raise ValueError(f"contents entry {e['key']} has no page number")
        if e["key"] in seen:
            raise ValueError(f"contents entry {e['key']} found twice")
        seen[e["key"]] = e
        if e["key"][0] == "lesson":
            e["label"] = (f"Unit {e['unit']} · Lesson {e['n']} · "
                          + contents_title(" ".join(e["title"])))
    exp = _expected_toc(toc)
    for key, page in exp.items():
        e = seen.get(key)
        if e is None:
            raise ValueError(f"contents page has no entry for bookmark {key}")
        if e["target"] is None:
            e["target"] = page                        # unit headings carry no printed number
        elif e["target"] != page:
            raise ValueError(f"contents {key}: printed page {e['target']} but bookmark {page}")
    extra = set(seen) - set(exp)
    if extra:
        raise ValueError(f"contents entries without a bookmark: {sorted(extra)}")
    out = []
    for e in entries:
        pg = doc[e["page"]].rect
        x0, y0, x1, y1 = _union(e["rects"])
        rect = [max(0.0, x0 - _PAD) / pg.width, max(0.0, y0 - _PAD) / pg.height,
                min(pg.width, x1 + _PAD) / pg.width, min(pg.height, y1 + _PAD) / pg.height]
        out.append({"page": e["page"], "rect": rect,
                    "target": e["target"], "label": e["label"]})
    for page in CONTENTS_PAGES:   # padding must not make neighbours overlap: split at the midpoint
        col = sorted((l for l in out if l["page"] == page), key=lambda l: l["rect"][1])
        for a, b in zip(col, col[1:]):
            if a["rect"][3] > b["rect"][1]:
                mid = (a["rect"][3] + b["rect"][1]) / 2
                a["rect"][3] = b["rect"][1] = mid
    for l in out:
        l["rect"] = [round(v, 4) for v in l["rect"]]
    return out
