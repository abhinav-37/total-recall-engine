#!/usr/bin/env python3
"""
server.py — Dev server for Agent Memory Viewer

Serves static files from the ui/ directory AND proxies:
  /api/*    → ChromaDB at localhost:8000  (read)
  /memory/* → REST server at localhost:3457 (write: create/update/delete)

Usage:
    python3 ui/server.py          # serves on http://localhost:3456
    python3 ui/server.py 4000     # custom port
"""

import sys
import os
import urllib.request
import urllib.error
from http.server import HTTPServer, SimpleHTTPRequestHandler

CHROMA_HOST = "http://localhost:8000"
REST_HOST   = "http://localhost:3457"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 3456

# Serve files from the ui/ directory
UI_DIR = os.path.dirname(os.path.abspath(__file__))


class ProxyHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=UI_DIR, **kwargs)

    def end_headers(self):
        # Disable caching for static files so JS/CSS changes are always picked up
        if not self.path.startswith("/api/") and not self.path.startswith("/memory"):
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
            self.send_header("Pragma", "no-cache")
        super().end_headers()

    def do_GET(self):
        if self.path.startswith("/api/") or self.path.startswith("/memory"):
            self._proxy()
        else:
            super().do_GET()

    def do_POST(self):
        if self.path.startswith("/api/") or self.path.startswith("/memory"):
            self._proxy()
        else:
            self.send_error(405, "Method Not Allowed")

    def do_PUT(self):
        if self.path.startswith("/memory"):
            self._proxy()
        else:
            self.send_error(405, "Method Not Allowed")

    def do_DELETE(self):
        if self.path.startswith("/memory"):
            self._proxy()
        else:
            self.send_error(405, "Method Not Allowed")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def _proxy(self):
        if self.path.startswith("/memory"):
            target = REST_HOST + self.path
        else:
            target = CHROMA_HOST + self.path
        content_length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(content_length) if content_length > 0 else None

        req = urllib.request.Request(
            target,
            data=body,
            method=self.command,
            headers={"Content-Type": self.headers.get("Content-Type", "application/json")},
        )

        try:
            with urllib.request.urlopen(req) as resp:
                data = resp.read()
                self.send_response(resp.status)
                self.send_header("Content-Type", resp.headers.get("Content-Type", "application/json"))
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(data)
        except urllib.error.HTTPError as e:
            data = e.read()
            self.send_response(e.code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except Exception as e:
            msg = str(e).encode()
            self.send_response(502)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(msg)))
            self.end_headers()
            self.wfile.write(msg)

    def log_message(self, fmt, *args):
        # Suppress favicon noise
        if "favicon" not in args[0]:
            super().log_message(fmt, *args)


if __name__ == "__main__":
    httpd = HTTPServer(("", PORT), ProxyHandler)
    print(f"Agent Memory Viewer → http://localhost:{PORT}")
    print(f"Proxying /api/* → {CHROMA_HOST}")
    print("Press Ctrl+C to stop.\n")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
