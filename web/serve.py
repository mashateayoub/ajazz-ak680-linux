#!/usr/bin/env python3
"""Serve the built ajazz-config web app on localhost.

WebHID only works in a secure context; http://127.0.0.1 counts as one, so a
plain local server is enough. Unknown paths fall back to index.html (the app
is a single-page app). Standard library only; binds to loopback only.

usage: serve.py [--port 4791] [BUILD_DIR]
"""
import argparse
import functools
import http.server
import os
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        path = self.translate_path(self.path)
        if not os.path.exists(path):
            self.path = "/index.html"
        return super().send_head()

    def list_directory(self, path):  # never list directories
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        # hashed bundles never change; everything else (index.html, manifest)
        # must be revalidated, or Chrome keeps running an old build after an
        # update (heuristic caching from Last-Modified)
        if self.path.startswith("/_app/immutable/"):
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):  # quiet: only errors
        if args and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)


def main() -> int:
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description=__doc__.strip().splitlines()[0])
    ap.add_argument("--port", type=int, default=4791)
    ap.add_argument("build", nargs="?", default=os.path.join(here, "build"))
    args = ap.parse_args()
    if not os.path.isfile(os.path.join(args.build, "index.html")):
        print(f"no build found in {args.build} (run npm run build)", file=sys.stderr)
        return 1
    handler = functools.partial(Handler, directory=args.build)
    with http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler) as srv:
        print(f"ajazz-config on http://127.0.0.1:{args.port}/", flush=True)
        srv.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
