"""Find a white-space spot for the credit line on every page image.

find_credit_spot(img_path) -> {"x": float, "y": float, "pill": bool}   (0-1 of the page)

The bottom BOTTOM_FRAC of the page is scanned for rows holding a near-white run (all channels
>= 245) of at least MIN_RUN of the width. Consecutive such rows form a band; the lowest band at
least MIN_BAND of the page height tall wins; the spot is the centre of the run in the band's
middle row. The printed footer bar (on the page-number side) counts as non-white. No band ->
translucent pill at bottom centre.
"""
import hashlib
import json
import os
import re

import pymupdf

TEXT = "Interactive Digital Adaptation by ELENA CARANFIL"
BOTTOM_FRAC = 0.06
MIN_RUN = 0.34
MIN_BAND = 0.012
WHITE = 245
# Footer bar (p006/p007): spans ~0-45 % of the width incl. its fading gradient, 94.8-96.7 % down.
FOOTER_ZONE = 0.48
ALGORITHM = 1   # bump when the scan logic itself changes
PILL = {"x": 0.5, "y": 0.975, "pill": True}

_TABLE = bytes(1 if v >= WHITE else 0 for v in range(256))
_RUN_RE = re.compile(rb"\x01+")


def _page_number(path):
    m = re.search(r"p(\d+)\.\w+$", os.path.basename(path))
    return int(m.group(1)) if m else None


def _white_mask(row, n, w):
    """One pixel row -> bytes of 0/1 (1 = near-white in every channel)."""
    chans = [row[c::n][:w] for c in range(3)] if n >= 3 else [row[0::n][:w]] * 3
    ints = [int.from_bytes(c.translate(_TABLE), "big") for c in chans]
    return (ints[0] & ints[1] & ints[2]).to_bytes(w, "big")


def find_credit_spot(img_path, page=None):
    """page: printed page number (default: parsed from the pNNN file name); decides the side
    of the footer bar. Without a number no footer zone is excluded."""
    pix = pymupdf.Pixmap(img_path)
    if pix.alpha:
        pix = pymupdf.Pixmap(pix, 0)
    w, h, n = pix.width, pix.height, pix.n
    page = _page_number(img_path) if page is None else page
    samples, stride = pix.samples, pix.stride
    y0 = int(h * (1 - BOTTOM_FRAC))
    min_px = int(w * MIN_RUN)
    zone = None
    if page is not None:
        zw = int(w * FOOTER_ZONE)
        zone = (0, zw) if page % 2 == 0 else (w - zw, w)
    best = []   # per scanned row: (start, end) of its longest qualifying run, or None
    for y in range(y0, h):
        mask = bytearray(_white_mask(samples[y * stride:y * stride + w * n], n, w))
        if zone:
            mask[zone[0]:zone[1]] = bytes(zone[1] - zone[0])
        run = None
        for m in _RUN_RE.finditer(bytes(mask)):
            if m.end() - m.start() >= min_px and (
                    run is None or m.end() - m.start() > run[1] - run[0]):
                run = (m.start(), m.end())
        best.append(run)
    min_rows = max(1, int(round(h * MIN_BAND)))
    i = len(best) - 1
    while i >= 0:   # bottom-up: the lowest band tall enough wins
        if best[i] is None:
            i -= 1
            continue
        end = i
        while i >= 0 and best[i] is not None:
            i -= 1
        start = i + 1
        if end - start + 1 >= min_rows:
            a, b = best[(start + end) // 2]
            return {"x": round((a + b) / 2 / w, 4),
                    "y": round((y0 + (start + end + 1) / 2) / h, 4), "pill": False}
    return dict(PILL)


def _params():
    return {"ALGORITHM": ALGORITHM, "BOTTOM_FRAC": BOTTOM_FRAC, "MIN_RUN": MIN_RUN,
            "MIN_BAND": MIN_BAND, "WHITE": WHITE, "FOOTER_ZONE": FOOTER_ZONE}


def build_credit(pages, root, cache_path):
    """pages: BOOK pages ([{n, img}]); root: dir the img paths are relative to.
    Returns {"text", "spots": {"n": {x, y, pill}}}. The committed cache holds
    {"params", "pages": {n: {x, y, pill, size, sha1}}}: an entry is valid while the image's
    size and sha1 match (mtime is ignored: clones and syncs change it); the whole cache is
    stale when params differ. The file is rewritten only when its content changes."""
    params = _params()
    old = {}
    if os.path.exists(cache_path):
        with open(cache_path, encoding="utf-8") as f:
            old = json.load(f)
    entries = old.get("pages", {}) if old.get("params") == params else {}
    spots, out = {}, {}
    for p in pages:
        path = os.path.join(root, p["img"])
        with open(path, "rb") as f:
            data = f.read()
        size, sha1 = len(data), hashlib.sha1(data).hexdigest()
        key = str(p["n"])
        c = entries.get(key)
        if c and c.get("size") == size and c.get("sha1") == sha1:
            spot = {k: c[k] for k in ("x", "y", "pill")}
        else:
            spot = find_credit_spot(path, p["n"])
        spots[key] = spot
        out[key] = dict(spot, size=size, sha1=sha1)
    text = json.dumps({"params": params, "pages": out}, indent=0, sort_keys=True) + "\n"
    os.makedirs(os.path.dirname(os.path.abspath(cache_path)), exist_ok=True)
    current = None
    if os.path.exists(cache_path):
        with open(cache_path, "rb") as f:
            current = f.read()
    if current != text.encode("utf-8"):
        with open(cache_path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    return {"text": TEXT, "spots": spots}
