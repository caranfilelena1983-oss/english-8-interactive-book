"""Local preview server for the e-book: like `python -m http.server`, but every response says
"Cache-Control: no-cache", so the browser re-checks files and always shows the latest build.

    python -E -P tools/serve.py [port]        (default 8080, serves ./site)
"""
import functools
import http.server
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache, must-revalidate")
        super().end_headers()


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    port = int(argv[0]) if argv else 8080
    handler = functools.partial(NoCacheHandler, directory=os.path.join(ROOT, "site"))
    with http.server.ThreadingHTTPServer(("", port), handler) as httpd:
        print("Serving the e-book at http://localhost:%d/ (no-cache)" % port)
        httpd.serve_forever()


if __name__ == "__main__":
    main()
