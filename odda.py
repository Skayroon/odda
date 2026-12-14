"""Odda launcher: serves the app from this machine and opens it in the browser.

Nothing is sent anywhere. The server listens on 127.0.0.1 only.
"""

import argparse
import functools
import http.server
import os
import sys
import threading
import webbrowser

DEFAULT_PORT = 4517


def app_dir() -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, "app")


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):  # keep the console quiet
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main() -> int:
    parser = argparse.ArgumentParser(description="Odda: offline AI toolkit")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--no-browser", action="store_true", help="do not open the browser")
    args = parser.parse_args()

    handler = functools.partial(Handler, directory=app_dir())
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)

    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"Odda is running at {url}")
    print("Keep this window open while you use it. Close it (or press Ctrl+C) to stop.")
    if not args.no_browser:
        threading.Timer(0.4, webbrowser.open, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
