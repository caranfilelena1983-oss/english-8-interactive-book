"""Second part of the site audit: uses the book the way a teacher does, with real clicks and keys.

    python -E -P tools/audit_tools.py

At four window sizes (board, laptop, tablet with touch, phone with touch) it:
  - counts animation frames on the cover and on a lesson page (a loop that never stops would
    keep the processor busy and make the book feel slow)
  - opens the contents drawer and jumps to a lesson; uses "Go to page" and Back
  - zooms in and out, switches one page / two pages, flips with the arrow keys
  - adds and removes a bookmark; draws with the pen, undoes; starts and stops the timer
  - plays a text, checks that the sound really runs and captions show, changes speed, closes
  - opens a glossary word, an activity (Esc closes) and an answer key by clicking their icons
  - opens a unit video with the play button (Esc closes)
  - changes the window size in the middle of a lesson and checks that nothing is left outside
Every step is reported; errors in the console and failed requests are collected as well.
"""
import functools
import http.server
import json
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8794
SIZES = [("board", 1920, 1080, False), ("laptop", 1366, 768, False), ("tablet", 768, 1024, True), ("phone", 390, 844, True)]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def handle(self):
        try:
            super().handle()
        except (ConnectionError, OSError):
            pass


RAF_COUNTER = """(() => { const real = window.requestAnimationFrame.bind(window); window.__raf = 0;
  window.requestAnimationFrame = (f) => real((t) => { window.__raf++; f(t); }); })();"""

INSIDE_JS = """() => { const bad = [];
  document.querySelectorAll('#eb-spread > .eb-page').forEach((page) => { const P = page.getBoundingClientRect();
    page.querySelectorAll('.eb-hs, .eb-gl-word, .eb-credit').forEach((e) => { const r = e.getBoundingClientRect();
      if (r.width && (r.left < P.left - 1.5 || r.right > P.right + 1.5 || r.top < P.top - 1.5 || r.bottom > P.bottom + 1.5)) bad.push(e.className); }); });
  return [bad.length, document.documentElement.scrollWidth > window.innerWidth + 1]; }"""


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(Quiet, directory=os.path.join(ROOT, "site")))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    problems = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True, args=["--autoplay-policy=no-user-gesture-required"])
        for name, w, h, touch in SIZES:
            ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch)
            ctx.add_init_script(RAF_COUNTER)
            page = ctx.new_page()
            errors = []
            page.on("console", lambda m: errors.append("console: " + m.text[:160]) if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append("script error: " + str(e)[:160]))
            page.on("response", lambda r: errors.append("HTTP %d %s" % (r.status, r.url[-60:])) if r.status >= 400 else None)

            def bad(step, what):
                problems.append("%-7s %-12s %s" % (name, step, what))
                print("   PROBLEM %s: %s" % (step, what), flush=True)

            def cur():
                return page.evaluate("() => EB.reader.current()")

            def tap(sel, nth=0):
                loc = page.locator(sel).nth(nth)
                (loc.tap if touch else loc.click)(timeout=5000)

            def visible(sel):
                return page.evaluate("(s) => { const e = document.querySelector(s); return !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden'; }", sel)

            def step(label, fn):
                try:
                    fn()
                except Exception as e:      # a step that cannot run is itself a finding
                    bad(label, "could not be done: " + " | ".join(x.strip() for x in str(e).splitlines()[:6])[:420])
                for e in errors:
                    bad(label, e)
                errors.clear()

            page.goto("http://127.0.0.1:%d/" % PORT)
            page.wait_for_function("window.EB && EB.reader && EB.reader.current().length > 0")
            page.evaluate("() => { localStorage.clear(); }")
            page.reload()
            page.wait_for_function("window.EB && EB.reader && EB.reader.current().length > 0")
            print("%s %dx%d" % (name, w, h), flush=True)

            def frames():
                page.evaluate("() => EB.reader.goTo(0)")
                page.wait_for_timeout(1500)
                a = page.evaluate("() => { window.__raf = 0; return new Promise((r) => setTimeout(() => r(window.__raf), 2000)); }")
                page.evaluate("() => EB.reader.goTo(6)")
                page.wait_for_timeout(1500)
                b = page.evaluate("() => { window.__raf = 0; return new Promise((r) => setTimeout(() => r(window.__raf), 2000)); }")
                print("   animation frames in 2 s: cover %d, lesson page %d" % (a, b), flush=True)
                if b > 12:
                    bad("frames", "an animation keeps running on a lesson page (%d frames in 2 s)" % b)
            step("frames", frames)

            def contents():
                tap("#eb-contents")
                page.wait_for_timeout(400)
                if not page.evaluate("() => document.getElementById('eb-drawer').classList.contains('is-open')"):
                    return bad("contents", "the drawer did not open")
                page.evaluate("() => { const d = document.querySelectorAll('#eb-toc details')[1]; if (d) d.open = true; }")
                link = page.locator("#eb-toc details").nth(1).locator(".eb-toc-link").nth(1)
                want = link.get_attribute("data-page")
                (link.tap if touch else link.click)()
                page.wait_for_timeout(800)
                if page.evaluate("() => document.getElementById('eb-drawer').classList.contains('is-open')"):
                    bad("contents", "the drawer stayed open after choosing a lesson")
                if int(want) not in cur():
                    bad("contents", "chose p. %s, the book shows %s" % (want, cur()))
            step("contents", contents)

            def goto_back():
                before = cur()
                if not visible("#eb-goto-input"):
                    return print("   (no Go to page box at this size)")
                page.fill("#eb-goto-input", "57")
                page.press("#eb-goto-input", "Enter")
                page.wait_for_timeout(800)
                if 57 not in cur():
                    bad("go to page", "typed 57, the book shows %s" % cur())
                tap("#eb-back")
                page.wait_for_timeout(800)
                if cur() != before:
                    bad("back", "Back went to %s, not to %s" % (cur(), before))
                page.fill("#eb-goto-input", "999")
                page.press("#eb-goto-input", "Enter")
                page.wait_for_timeout(300)
                if cur() != before:
                    bad("go to page", "a page that does not exist moved the book")
            step("go to page", goto_back)

            def zoom_layout_keys():
                page.evaluate("() => EB.reader.goTo(8)")
                page.wait_for_timeout(600)
                if visible("#eb-zoom-in"):
                    tap("#eb-zoom-in"); tap("#eb-zoom-in")
                    page.wait_for_timeout(300)
                    z = page.evaluate("() => EB.reader.getZoom()")
                    if abs(z - 1.5) > 0.01:
                        bad("zoom", "two steps in gave %s, not 1.5" % z)
                    tap("#eb-zoom-out"); tap("#eb-zoom-out")
                    page.wait_for_timeout(300)
                    if page.evaluate("() => EB.reader.getZoom()") != 1:
                        bad("zoom", "zoom did not return to 100 %")
                if visible("#eb-single") and w >= 900:
                    tap("#eb-single")
                    page.wait_for_timeout(500)
                    if len(cur()) != 1:
                        bad("layout", "one-page mode shows %s" % cur())
                    tap("#eb-double")
                    page.wait_for_timeout(500)
                    if len(cur()) != 2:
                        bad("layout", "two-page mode shows %s" % cur())
                a = cur()
                page.keyboard.press("ArrowRight")
                page.wait_for_timeout(700)
                b = cur()
                page.keyboard.press("ArrowLeft")
                page.wait_for_timeout(700)
                if a == b or cur() != a:
                    bad("keys", "arrow keys: %s -> %s -> %s" % (a, b, cur()))
            step("zoom/layout", zoom_layout_keys)

            def bookmark():
                tap("#eb-bookmark")
                page.wait_for_timeout(300)
                if not visible(".eb-bm-pop"):
                    return bad("bookmark", "the bookmark list did not open")
                tap(".eb-bm-toggle")
                page.wait_for_timeout(200)
                saved = page.evaluate("() => JSON.stringify(Object.keys(localStorage).filter((k) => /bookmark|bm/i.test(k)).map((k) => localStorage.getItem(k)))")
                if not page.evaluate("() => !!document.querySelector('.eb-bm-row')"):
                    bad("bookmark", "no row appeared for the new bookmark (stored: %s)" % saved[:80])
                if visible(".eb-bm-rm"):
                    tap(".eb-bm-rm")
                page.keyboard.press("Escape")
                page.wait_for_timeout(200)
                if visible(".eb-bm-pop"):
                    tap("#eb-bookmark")
            step("bookmark", bookmark)

            def pen():
                tap("#eb-annotate")
                page.wait_for_timeout(300)
                if not visible(".eb-tools"):
                    return bad("pen", "the tools did not open")
                tap('.eb-tools [data-tool="pen"]')
                box = page.locator("#eb-spread > .eb-page").first.bounding_box()
                x0, y0 = box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.5
                before = cur()
                page.mouse.move(x0, y0)
                page.mouse.down()
                for k in range(1, 12):
                    page.mouse.move(x0 + k * 9, y0 + (k % 3) * 6)
                page.mouse.up()
                page.wait_for_timeout(300)
                if cur() != before:
                    bad("pen", "drawing turned the page")
                inked = page.evaluate("() => Object.keys(localStorage).filter((k) => k.indexOf('ink') >= 0).length")
                undo_on = page.evaluate("""() => { const b = document.querySelector('.eb-tools [data-cmd="undo"]'); return !!b && !b.disabled; }""")
                if not inked or not undo_on:
                    bad("pen", "the stroke was not kept (saved pages: %d, undo ready: %s)" % (inked, undo_on))
                else:
                    tap('.eb-tools [data-cmd="undo"]')
                    page.wait_for_timeout(200)
                tap('.eb-tools [data-tool="pointer"]')
                tap("#eb-annotate")
                page.wait_for_timeout(200)
            step("pen", pen)

            def timer():
                tap("#eb-timer")
                page.wait_for_timeout(300)
                if not visible(".eb-tm"):
                    return bad("timer", "the timer did not open")
                read = "() => document.querySelector('.eb-tm-read').textContent"
                a = page.evaluate(read)
                tap(".eb-tm-go")                    # starts; the big timer shrinks to its corner chip
                page.wait_for_timeout(2300)
                b = page.evaluate(read)
                if a == b:
                    bad("timer", "the time does not run (%s)" % a)
                if not visible(".eb-tm-chip"):
                    bad("timer", "no corner chip while the timer runs")
                else:
                    r = page.evaluate("() => { const r = document.querySelector('.eb-tm-chip').getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < -1; }")
                    if r:
                        bad("timer", "the corner chip is partly off the screen")
                    tap(".eb-tm-chip-btn")          # pause
                    page.wait_for_timeout(1300)
                    c = page.evaluate(read)
                    page.wait_for_timeout(1300)
                    if page.evaluate(read) != c:
                        bad("timer", "Pause does not stop the time")
                    page.locator(".eb-tm-chip-btn").last.dispatch_event("click")    # close
                page.wait_for_timeout(200)
                if visible(".eb-tm-chip") or visible(".eb-tm"):
                    bad("timer", "the timer did not close")
            step("timer", timer)

            def audio():
                page.evaluate("() => EB.reader.goTo(6)")
                page.wait_for_timeout(700)
                tap(".eb-hs-audio")
                page.wait_for_timeout(2500)
                if not visible(".eb-player"):
                    return bad("audio", "the player did not open")
                st = page.evaluate("""() => { const shown = (e) => !!e && !e.hidden && e.getBoundingClientRect().width > 0;
                    const c = document.querySelector('.eb-pl-caption'), m = document.querySelector('.eb-pl-msg');
                    const r = document.querySelector('.eb-player').getBoundingClientRect();
                    const seek = document.querySelector('.eb-pl-seek');
                    return {t: seek ? Number(seek.value) : -1, time: (document.querySelector('.eb-pl-time') || {}).textContent,
                            cap: shown(c) ? c.textContent.trim().length : -1, msg: shown(m) ? m.textContent.trim() : '',
                            off: r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < -1}; }""")
                if st["msg"]:
                    bad("audio", "the player says: " + st["msg"])
                if st["t"] <= 0:
                    bad("audio", "the sound does not move (%s)" % st["time"])
                if st["cap"] == 0:
                    bad("audio", "no caption text while playing")
                if st["off"]:
                    bad("audio", "the player is partly off the screen")
                if visible(".eb-pl-speed"):
                    tap(".eb-pl-speed")
                tap(".eb-pl-play")
                tap(".eb-pl-close")
                page.wait_for_timeout(200)
                if visible(".eb-player"):
                    bad("audio", "the player did not close")
            step("audio", audio)

            def word_activity_key():
                page.evaluate("() => EB.reader.goTo(6)")
                page.wait_for_timeout(600)
                tap(".eb-gl-word")
                page.wait_for_timeout(400)
                if not visible(".eb-gl-pop"):
                    bad("glossary", "the word did not open")
                page.keyboard.press("Escape")
                page.evaluate("() => EB.reader.goTo(7)")
                page.wait_for_timeout(700)
                tap(".eb-hs-activity")
                page.wait_for_timeout(600)
                if not page.evaluate("() => EB.activities.isOpen()"):
                    bad("activity", "the hand icon did not open the activity")
                page.keyboard.press("Escape")
                page.wait_for_timeout(400)
                if page.evaluate("() => EB.activities.isOpen()"):
                    bad("activity", "Esc did not close the activity")
                tap(".eb-hs-answers")
                page.wait_for_timeout(600)
                if not page.evaluate("() => EB.answersPanel.isOpen()"):
                    bad("key", "the key icon did not open the answers")
                page.evaluate("() => EB.answersPanel.close()")
            step("icons", word_activity_key)

            def video():
                page.evaluate("() => EB.reader.goTo('unit-3')")
                page.wait_for_timeout(900)
                tap(".eb-uv-poster")
                page.wait_for_timeout(2500)
                st = page.evaluate("""() => { const v = document.querySelector('.eb-uv-video'); if (!v) return null;
                    const r = v.getBoundingClientRect(); return {t: v.currentTime, w: r.width, off: r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1}; }""")
                if not st:
                    return bad("video", "the player did not open")
                if st["t"] <= 0.2:
                    bad("video", "the video does not play")
                if st["off"]:
                    bad("video", "the video is partly off the screen")
                page.keyboard.press("Escape")
                page.wait_for_timeout(300)
                if visible(".eb-uv-modal"):
                    bad("video", "Esc did not close the video")
            step("video", video)

            def resize():
                page.evaluate("() => EB.reader.goTo(10)")
                page.wait_for_timeout(600)
                for ww, hh in ((700, 900), (1100, 600), (w, h)):
                    page.set_viewport_size({"width": ww, "height": hh})
                    page.wait_for_timeout(600)
                    out, side = page.evaluate(INSIDE_JS)
                    if out or side:
                        bad("resize", "at %dx%d: %d things outside the page, sideways scroll: %s" % (ww, hh, out, side))
                    if 10 not in cur():
                        bad("resize", "the book lost its page at %dx%d (%s)" % (ww, hh, cur()))
            step("resize", resize)
            ctx.close()
        browser.close()
    srv.shutdown()
    print("\nPROBLEMS: %d" % len(problems))
    for x in problems:
        print("  " + x)
    with open(os.path.join(ROOT, "tools", "audit-tools-report.json"), "w", encoding="utf-8") as f:
        json.dump(problems, f, ensure_ascii=False, indent=1)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
