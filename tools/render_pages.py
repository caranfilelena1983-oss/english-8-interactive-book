"""Render every PDF page to site/pages/p{printed:03d}.jpg and write book.json."""
import json
import os
import sys

import pymupdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pdfbook  # noqa: E402

DPI = 200
JPG_QUALITY = 82


def main(pdf_path, out_dir="site/pages", manifest="content/book.json"):
    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(os.path.dirname(manifest) or ".", exist_ok=True)
    pages = []
    with pymupdf.open(pdf_path) as doc:
        for i, page in enumerate(doc):
            n = pdfbook.printed(i + 1)
            name = f"p{n:03d}.jpg"
            pix = page.get_pixmap(dpi=DPI)
            pix.save(os.path.join(out_dir, name), jpg_quality=JPG_QUALITY)
            pages.append({"n": n, "img": f"pages/{name}", "w": pix.width, "h": pix.height})
        data = {"pageCount": len(pages), "pages": pages, "toc": pdfbook.load_toc(doc)}
    with open(manifest, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    return data


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("usage: render_pages.py PDF [out_dir] [manifest]")
    main(*sys.argv[1:4])
