"""Walks through the whole e-book in a real browser and reports everything that looks broken.

    python -E -P tools/audit_site.py [--quick]        report: tools/audit-report.json (+ summary on screen)

What it checks, at three window sizes (wide two-page, laptop, phone with touch):
  pages        every view of the book: page pictures load, nothing sticks out of its page (icons,
               glossary words, credit line, contents links), icon capsules do not sit on each
               other, no sideways scrolling, no script errors, no failed requests, slow page turns
  activities   every interactive activity opens, fits the window, "Show all answers" + "Check"
               gives an all-correct result, the window closes and leaves no saved state
  keys         the answers panel of every activity has rows and fits the window
  glossary     every entry has its texts and rectangles; every popover fits the window
  contents     every entry of the drawer and of the printed contents pages leads to a real page
  audio        every sound file exists, is not empty and is as long as its captions need
  videos       unit videos and their covers exist; the player opens and plays
  library      the teacher site's static pages have no sideways scrolling and no script errors
"""
import functools
import http.server
import json
import os
import subprocess
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
PORT, PORT_LIB = 8795, 8796
SIZES = [("wide", 1600, 900, False), ("laptop", 1280, 720, False), ("phone", 390, 844, True)]
QUICK = "--quick" in sys.argv


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def handle(self):
        try:
            super().handle()
        except (ConnectionError, OSError):
            pass


def serve(directory, port):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Quiet, directory=directory))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


VIEW_JS = r"""
() => {
  const out = [];
  const add = (kind, what) => out.push({kind, what});
  const inside = (r, p, tol) => r.left >= p.left - tol && r.right <= p.right + tol && r.top >= p.top - tol && r.bottom <= p.bottom + tol;
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  document.querySelectorAll('#eb-spread > .eb-page').forEach((page) => {
    const key = page.dataset.page, P = page.getBoundingClientRect();
    const img = page.querySelector(':scope > img');
    if (img && !(img.complete && img.naturalWidth > 0)) add('image', 'page ' + key + ': picture did not load');
    for (const sel of ['.eb-hs', '.eb-gl-word', '.eb-credit', '.eb-cl-link', '.eb-uv-poster', '.eb-uv-lesson', '.eb-uv-ask']) {
      page.querySelectorAll(sel).forEach((e) => {
        if (!vis(e)) return;
        const r = e.getBoundingClientRect();
        if (!inside(r, P, 1.5)) add('outside', 'page ' + key + ': ' + sel + ' sticks out of the page by ' +
          Math.round(Math.max(P.left - r.left, r.right - P.right, P.top - r.top, r.bottom - P.bottom)) + ' px' +
          (e.getAttribute('aria-label') ? ' (' + e.getAttribute('aria-label').slice(0, 50) + ')' : ''));
      });
    }
    const caps = [...page.querySelectorAll('.eb-hs')].filter(vis).map((e) => ({e, r: e.getBoundingClientRect()}));
    window.__seen = window.__seen || {caps: 0, words: 0, credits: 0};
    window.__seen.caps += caps.length;
    window.__seen.words += page.querySelectorAll('.eb-gl-word').length;
    window.__seen.credits += page.querySelectorAll('.eb-credit').length;
    for (let i = 0; i < caps.length; i++) for (let j = i + 1; j < caps.length; j++) {
      const a = caps[i].r, b = caps[j].r;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 1 && h > 1 && w * h > 0.12 * Math.min(a.width * a.height, b.width * b.height))
        add('overlap', 'page ' + key + ': two icon capsules overlap (' + Math.round(w) + 'x' + Math.round(h) + ' px)');
    }
    const credit = page.querySelector('.eb-credit');
    if (credit && vis(credit)) {
      const c = credit.getBoundingClientRect();
      caps.forEach(({r}) => {
        const w = Math.min(c.right, r.right) - Math.max(c.left, r.left), h = Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top);
        if (w > 2 && h > 2) add('overlap', 'page ' + key + ': an icon capsule covers the credit line');
      });
    }
    const uv = page.querySelector('.eb-uv');
    if (uv) {
      const les = uv.querySelector('.eb-uv-lessons'), foot = uv.querySelector('.eb-uv-foot');
      if (les && foot && les.getBoundingClientRect().bottom > foot.getBoundingClientRect().top)
        add('outside', 'page ' + key + ': the lesson list runs into the footer');
      const pi = uv.querySelector('.eb-uv-poster img');
      if (pi && !(pi.complete && pi.naturalWidth > 0)) add('image', 'page ' + key + ': video cover did not load');
    }
  });
  const de = document.documentElement;
  if (de.scrollWidth > window.innerWidth + 1) add('scroll', 'the window scrolls sideways (' + de.scrollWidth + ' > ' + window.innerWidth + ')');
  for (const id of ['eb-prev', 'eb-next', 'eb-contents', 'eb-back', 'eb-zoom-in', 'eb-zoom-out', 'eb-annotate', 'eb-timer', 'eb-bookmark']) {
    const e = document.getElementById(id) || document.querySelector('[data-action="' + id.slice(3) + '"]');
    if (!e || !vis(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1 || r.right > window.innerWidth + 1 || r.top < -1 || r.bottom > window.innerHeight + 1) add('outside', 'button #' + id + ' is partly off the screen');
  }
  return out;
}
"""

ACT_JS = r"""
async (id) => {
  const out = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const btn = (t) => [...document.querySelectorAll('.eb-act-btn')].find((b) => b.offsetParent && b.textContent.trim() === t);
  let opened;
  const t0 = performance.now();
  try { opened = EB.activities.open(id); } catch (e) { return [{kind: 'activity', what: id + ': open() threw ' + e.message}]; }
  if (!opened) return [{kind: 'activity', what: id + ': did not open'}];
  const took = performance.now() - t0;
  if (took > 300) out.push({kind: 'slow', what: id + ': opening took ' + Math.round(took) + ' ms'});
  await wait(60);
  await Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => {}))), wait(900)]);
  const body = document.querySelector('.eb-act-body');
  if (!body || !body.offsetParent) return [{kind: 'activity', what: id + ': window is not visible'}];
  if (!body.textContent.trim() && !body.querySelector('input, button, [draggable], .eb-df-chip')) out.push({kind: 'activity', what: id + ': the window is empty'});
  if (body.scrollWidth > body.clientWidth + 2) out.push({kind: 'activity', what: id + ': content is wider than the window (' + body.scrollWidth + ' > ' + body.clientWidth + ')'});
  const W = window.innerWidth, H = window.innerHeight;
  document.querySelectorAll('.eb-act-btn, .eb-act-nav, .eb-act-x').forEach((b) => {
    if (!b.offsetParent) return;
    const r = b.getBoundingClientRect();
    if (r.left < -1 || r.right > W + 1 || r.bottom > H + 1 || r.top < -1) out.push({kind: 'activity', what: id + ': button "' + b.textContent.trim().slice(0, 20) + '" is partly off the screen'});
  });
  body.querySelectorAll('img').forEach((im) => { if (!(im.complete && im.naturalWidth > 0)) out.push({kind: 'activity', what: id + ': a picture inside did not load'}); });
  const all = btn('Show all answers');
  if (!all) out.push({kind: 'activity', what: id + ': no "Show all answers" button'});
  else {
    all.click(); await wait(40);
    const check = btn('Check');
    if (check) {
      check.click(); await wait(60);
      const card = document.querySelector('.eb-act-fb-card');
      if (card && card.offsetParent && !card.classList.contains('is-good')) out.push({kind: 'answers', what: id + ': the full answers are NOT accepted as correct (' + card.textContent.trim().slice(0, 60) + ')'});
      if (document.querySelector('.eb-act-body .eb-act-bad')) out.push({kind: 'answers', what: id + ': an item is marked wrong after "Show all answers"'});
      const ok = btn('OK'); if (ok) { ok.click(); await wait(30); }
    }
  }
  const real = window.confirm; window.confirm = () => true;
  const again = btn('Start again'); if (again) { again.click(); await wait(30); }
  window.confirm = real;
  EB.activities.close();
  await wait(30);
  if (document.body.classList.contains('eb-modal-open')) out.push({kind: 'activity', what: id + ': the page stays locked after closing'});
  if (localStorage.getItem('eb8:act:' + id)) out.push({kind: 'activity', what: id + ': saved state is left after Start again'});
  return out;
}
"""

KEY_JS = r"""
async (id) => {
  const out = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try { EB.answersPanel.show(id); } catch (e) { return [{kind: 'key', what: id + ': answers panel threw ' + e.message}]; }
  await wait(380);      // the panel slides in for a quarter of a second
  const p = document.getElementById('eb-ans');
  if (!p || !p.offsetParent) return [{kind: 'key', what: id + ': answers panel did not open'}];
  if (p.querySelector('.eb-ans-empty')) out.push({kind: 'key', what: id + ': no answers in the key'});
  if (!p.querySelector('.eb-ans-row')) out.push({kind: 'key', what: id + ': the key has no rows'});
  p.querySelectorAll('.eb-ans-a').forEach((a) => { if (!a.textContent.trim()) out.push({kind: 'key', what: id + ': an empty answer line'}); });
  const r = p.getBoundingClientRect();
  if (r.left < -1 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1) out.push({kind: 'key', what: id + ': the answers panel is partly off the screen'});
  const b = p.querySelector('.eb-ans-body');
  if (b && b.scrollWidth > b.clientWidth + 2) out.push({kind: 'key', what: id + ': the key is wider than its panel'});
  EB.answersPanel.close();
  return out;
}
"""

GLOSS_JS = r"""
async (step) => {
  const out = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const g = BOOK.glossary || [];
  g.forEach((e, i) => {
    const where = 'glossary "' + e.text + '" (p. ' + e.page + ')';
    if (!e.text || !e.rects || !e.rects.length) out.push({kind: 'glossary', what: where + ': no text or place'});
    (e.rects || []).forEach((r) => { if (r.some((v) => v < 0 || v > 1) || r[2] <= r[0] || r[3] <= r[1]) out.push({kind: 'glossary', what: where + ': rectangle outside the page'}); });
    if (!e.hideMeaning && (!e.ru || !e.en)) out.push({kind: 'glossary', what: where + ': translation or explanation is missing'});
    if (e.audio && !(BOOK.audio || {})[e.audio]) out.push({kind: 'glossary', what: where + ': its sound is not in the book'});
  });
  for (let i = 0; i < g.length; i += step) {
    EB.reader.goTo(g[i].page); await wait(120);
    if (!EB.glossary.show(i)) { out.push({kind: 'glossary', what: 'popover for "' + g[i].text + '" (p. ' + g[i].page + ') did not open'}); continue; }
    await wait(40);
    const p = document.querySelector('.eb-gl-pop');
    if (p) { const r = p.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1) out.push({kind: 'glossary', what: 'popover for "' + g[i].text + '" (p. ' + g[i].page + ') is partly off the screen'}); }
    EB.glossary.close();
  }
  return out;
}
"""

LINKS_JS = r"""
async () => {
  const out = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  document.querySelectorAll('#eb-toc .eb-toc-link').forEach((b) => {
    const k = b.getAttribute('data-page');
    if (!EB.reader.goTo(/^\d+$/.test(k) ? Number(k) : k)) out.push({kind: 'contents', what: 'drawer entry "' + b.textContent.trim().slice(0, 50) + '" leads nowhere'});
  });
  const pages = new Set((BOOK.pages || []).map((p) => p.n));
  (BOOK.contentsLinks || []).forEach((l) => { if (!pages.has(l.target)) out.push({kind: 'contents', what: 'printed contents link to p. ' + l.target + ' leads nowhere'}); });
  (BOOK.hotspots || []).forEach((h) => {
    if (!pages.has(h.page)) out.push({kind: 'hotspot', what: 'icon on a missing page ' + h.page});
    if (h.x < 0 || h.x > 1 || h.y < 0 || h.y > 1) out.push({kind: 'hotspot', what: 'icon outside page ' + h.page});
    if (h.audio && !(BOOK.audio || {})[h.audio]) out.push({kind: 'hotspot', what: 'p. ' + h.page + ': sound "' + h.audio + '" is not in the book'});
  });
  const acts = {};
  Object.values(BOOK.lessons || {}).forEach((ls) => (ls.activities || []).forEach((a) => { acts[a.id] = a; }));
  (BOOK.hotspots || []).forEach((h) => { if (h.activity && !acts[h.activity]) out.push({kind: 'hotspot', what: 'p. ' + h.page + ': activity "' + h.activity + '" does not exist'}); });
  const withIcon = new Set((BOOK.hotspots || []).map((h) => h.activity).filter(Boolean));
  Object.keys(acts).forEach((id) => { if (!withIcon.has(id) && acts[id].interactive !== false) out.push({kind: 'hotspot', what: 'activity ' + id + ' has no icon on any page'}); });
  (BOOK.hotspots || []).forEach((h) => {
    const want = (h.icons || []);
    if (want.includes('activity') && h.activity && acts[h.activity] && acts[h.activity].interactive === false)
      out.push({kind: 'hotspot', what: 'p. ' + h.page + ': a hand icon for ' + h.activity + ', which is not interactive'});
  });
  for (const u of (BOOK.unitVideos || [])) {
    if (!EB.reader.goTo('unit-' + u.unit)) { out.push({kind: 'video', what: 'unit ' + u.unit + ': its video page is missing'}); continue; }
    await wait(150);
    if (!EB.unitVideo.open(u.unit)) { out.push({kind: 'video', what: 'unit ' + u.unit + ': the player did not open'}); continue; }
    const v = document.querySelector('.eb-uv-video');
    for (let k = 0; k < 120 && v.readyState < 2 && !v.error; k++) await wait(100);
    if (v.error || v.readyState < 2) out.push({kind: 'video', what: 'unit ' + u.unit + ': the video does not load'});
    else if (Math.abs(v.duration - u.duration) > 1.5) out.push({kind: 'video', what: 'unit ' + u.unit + ': length ' + v.duration.toFixed(1) + ' s, the page says ' + u.duration});
    EB.unitVideo.close();
    if (document.body.classList.contains('eb-modal-open')) out.push({kind: 'video', what: 'unit ' + u.unit + ': the page stays locked after closing'});
  }
  return out;
}
"""


def audio_checks():
    out = []
    with open(os.path.join(SITE, "data", "book.js"), encoding="utf-8") as f:
        s = f.read()
    book = json.loads(s[s.index("{"):s.rindex("}") + 1])
    for aid, a in sorted(book.get("audio", {}).items()):
        path = os.path.join(SITE, a.get("src", ""))
        if not os.path.isfile(path) or os.path.getsize(path) < 800:
            out.append({"kind": "audio", "what": "%s: file %s is missing or empty" % (aid, a.get("src"))})
            continue
        if QUICK:
            continue
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                           capture_output=True, text=True)
        try:
            dur = float(r.stdout.strip())
        except ValueError:
            out.append({"kind": "audio", "what": "%s: not a readable sound file" % aid})
            continue
        if dur < 0.25:
            out.append({"kind": "audio", "what": "%s: only %.2f s long" % (aid, dur)})
        cues = a.get("cues") or []
        if cues and cues[-1].get("end", 0) > dur + 1.0:
            out.append({"kind": "audio", "what": "%s: captions run to %.1f s but the sound is %.1f s" % (aid, cues[-1]["end"], dur)})
        if not a.get("word") and not (a.get("transcript") or cues):
            out.append({"kind": "audio", "what": "%s: no text to show" % aid})
    for v in book.get("unitVideos", []):
        for k in ("src", "poster"):
            if not os.path.isfile(os.path.join(SITE, v[k])):
                out.append({"kind": "video", "what": "unit %d: %s is missing" % (v["unit"], v[k])})
    return out, book


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    report, slow = [], []
    found, book = audio_checks()
    report += [dict(x, size="files") for x in found]
    print("files checked: %d sounds, %d issues" % (len(book.get("audio", {})), len(found)), flush=True)
    acts = [a for ls in book["lessons"].values() for a in ls.get("activities", [])]
    keyed = {h.get("activity") for h in book["hotspots"] if "answers" in (h.get("icons") or [])}
    s1 = serve(SITE, PORT)
    s2 = serve(os.path.join(ROOT, "library", "public"), PORT_LIB)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(channel="msedge", headless=True, args=["--autoplay-policy=no-user-gesture-required"])
            for name, w, h, touch in SIZES:
                ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch,
                                          device_scale_factor=2 if touch else 1)
                page = ctx.new_page()
                errors = []
                page.on("console", lambda m: errors.append("console: " + m.text[:200]) if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append("script error: " + str(e)[:200]))
                page.on("requestfailed", lambda r: errors.append("failed request: " + r.url[-80:])
                        if "ERR_ABORTED" not in (r.failure or "") else None)
                page.on("response", lambda r: errors.append("HTTP %d: %s" % (r.status, r.url[-80:])) if r.status >= 400 else None)
                page.goto("http://127.0.0.1:%d/" % PORT)
                page.wait_for_function("window.EB && EB.reader && EB.reader.current().length > 0")
                page.evaluate("() => { localStorage.clear(); }")
                page.reload()
                page.wait_for_function("window.EB && EB.reader && EB.reader.current().length > 0")

                def take(kind_from, items, where=""):
                    for x in items:
                        report.append(dict(x, size=name, where=where))
                    for e in errors:
                        report.append({"kind": "error", "what": e, "size": name, "where": where or kind_from})
                    errors.clear()

                # ---- every view of the book
                page.evaluate("() => EB.reader.goTo(0)")
                views, guard = 0, 0
                while guard < 400:
                    guard += 1
                    page.wait_for_function("""() => [...document.querySelectorAll('#eb-spread > .eb-page > img')]
                        .every((i) => i.complete) && !document.querySelector('.eb-flip')""", timeout=15000)
                    page.wait_for_timeout(40)
                    view = page.evaluate("() => EB.reader.current()")
                    take("view", page.evaluate(VIEW_JS), "view %s" % view)
                    views += 1
                    t = page.evaluate("""async () => { const a = JSON.stringify(EB.reader.current()); const t0 = performance.now();
                        EB.reader.next(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                        return [a !== JSON.stringify(EB.reader.current()), performance.now() - t0]; }""")
                    if t[1] > 250:
                        slow.append({"size": name, "after": view, "ms": round(t[1])})
                    if not t[0]:
                        break
                seen = page.evaluate("() => window.__seen || {}")
                print("%-6s %d views walked: %s icon capsules, %s glossary words, %s credit lines measured"
                      % (name, views, seen.get("caps"), seen.get("words"), seen.get("credits")), flush=True)

                # ---- contents, icons, videos
                take("links", page.evaluate(LINKS_JS), "contents and icons")

                # ---- activities and keys
                page.evaluate("() => EB.reader.goTo(6)")
                n_act = n_key = 0
                for a in acts:
                    if a.get("interactive") is not False:
                        take("activity", page.evaluate(ACT_JS, a["id"]), "activity " + a["id"])
                        n_act += 1
                    if a["id"] in keyed:
                        take("key", page.evaluate(KEY_JS, a["id"]), "key " + a["id"])
                        n_key += 1
                print("%-6s %d activities, %d keys opened" % (name, n_act, n_key), flush=True)

                # ---- glossary
                take("glossary", page.evaluate(GLOSS_JS, 9 if QUICK else 1), "glossary")
                left = page.evaluate("() => Object.keys(localStorage).filter((k) => k.startsWith('eb8:act:')).length")
                if left:
                    report.append({"kind": "activity", "what": "%d activities left saved state behind" % left, "size": name})
                ctx.close()

            # ---- the teacher site's static pages
            for name, w, h, touch in SIZES:
                ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch)
                page = ctx.new_page()
                errs = []
                page.on("pageerror", lambda e: errs.append("script error: " + str(e)[:200]))
                for path in ("index.html", "library.html"):
                    page.goto("http://127.0.0.1:%d/%s" % (PORT_LIB, path))
                    page.wait_for_timeout(700)
                    wide = page.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
                    if wide[0] > wide[1] + 1:
                        report.append({"kind": "library", "what": "%s scrolls sideways (%d > %d)" % (path, wide[0], wide[1]), "size": name})
                    off = page.evaluate("""() => [...document.querySelectorAll('a, button, input, h1, h2, img')].filter((e) => {
                        const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > window.innerWidth + 1); })
                        .map((e) => e.tagName + ' ' + (e.textContent || e.name || e.alt || '').trim().slice(0, 30))""")
                    for o in off:
                        report.append({"kind": "library", "what": "%s: %s is partly off the screen" % (path, o), "size": name})
                    for e in errs:
                        report.append({"kind": "library", "what": "%s: %s" % (path, e), "size": name})
                    errs.clear()
                ctx.close()
            browser.close()
    finally:
        s1.shutdown()
        s2.shutdown()

    with open(os.path.join(ROOT, "tools", "audit-report.json"), "w", encoding="utf-8") as f:
        json.dump({"issues": report, "slow": slow}, f, ensure_ascii=False, indent=1)
    kinds = {}
    for x in report:
        kinds.setdefault(x["kind"], []).append(x)
    print("\nISSUES: %d   slow page turns: %d" % (len(report), len(slow)))
    for k in sorted(kinds):
        uniq = {}
        for x in kinds[k]:
            uniq.setdefault(x["what"], set()).add(x["size"])
        print("\n[%s] %d (%d different)" % (k, len(kinds[k]), len(uniq)))
        for what, sizes in list(uniq.items())[:40]:
            print("   %s   {%s}" % (what, ",".join(sorted(sizes))))
        if len(uniq) > 40:
            print("   ... and %d more" % (len(uniq) - 40))
    if slow:
        print("\nslowest turns:", sorted(slow, key=lambda s: -s["ms"])[:8])
    return 1 if report else 0


if __name__ == "__main__":
    sys.exit(main())
