"""Read the entry ids of the live final Google Form and write them into content/feedback-final.json,
so the book can open the form with a teacher's answers already filled in (site/js/reader/evaluation.js).

    python -E -P tools/feedback/form_entries.py https://docs.google.com/forms/d/e/<id>/viewform

The public form page carries its questions in FB_PUBLIC_LOAD_DATA_: [item id, title, help, type,
[[entry id, choices, ...]]]. Each answerable item of the questionnaire (a before/after question
gives two: "<title> — Before implementation", "... — After implementation") is found by its exact
title; a missing one stops the script (the form and the content file differ: run updateFinalForm).
"""
import json
import os
import re
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CONTENT = os.path.join(ROOT, "content", "feedback-final.json")


def answer_items(fb):
    """[(id, title)] of the items that take an answer, as tools/feedback/feedback.gs builds them."""
    pp = fb.get("prepost") or {}
    out = []
    for it in (fb.get("fields") or []) + (fb.get("questions") or []):
        if it["kind"] == "section":
            continue
        if it["kind"] == "prepost":
            out.append((it["id"] + "_before", it["title"] + " — " + pp.get("before", "Before implementation")))
            out.append((it["id"] + "_after", it["title"] + " — " + pp.get("after", "After implementation")))
        else:
            out.append((it["id"], it["title"]))
    return out


def parse_entries(html):
    """{title: "entry.<id>"} from the public form page."""
    m = re.search(r"FB_PUBLIC_LOAD_DATA_\s*=\s*(\[.*?\]);\s*</script>", html, re.S)
    if not m:
        raise ValueError("FB_PUBLIC_LOAD_DATA_ not found (is the form published?)")
    data = json.loads(m.group(1))
    out = {}
    for item in data[1][1] or []:
        title, parts = item[1], item[4] if len(item) > 4 else None
        if parts and parts[0] and parts[0][0] is not None:
            out[title] = "entry." + str(parts[0][0])
    return out


def main(url):
    if not re.fullmatch(r"https://docs\.google\.com/forms/d/e/[\w-]+/viewform", url):
        raise SystemExit("give the form's public link: https://docs.google.com/forms/d/e/<id>/viewform")
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as r:
        html = r.read().decode("utf-8")
    found = parse_entries(html)
    with open(CONTENT, encoding="utf-8") as f:
        fb = json.load(f)
    entries, lost = {}, []
    for iid, title in answer_items(fb):
        if title in found:
            entries[iid] = found[title]
        else:
            lost.append(title)
    if lost:
        raise SystemExit("not in the live form (run updateFinalForm first): " + "; ".join(lost))
    fb["formUrl"], fb["entries"] = url, entries
    with open(CONTENT, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(fb, ensure_ascii=False, indent=2) + "\n")
    print("content/feedback-final.json: formUrl and %d entry ids written" % len(entries))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1] if len(sys.argv) > 1 else "")
