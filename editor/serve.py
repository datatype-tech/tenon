"""Loopback scene editor. Only the command-line level can be previewed or saved."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit

from workspace import Workspace, Conflict
from assets import Graph, report

web = Path(__file__).resolve().parent
files = {"/": ("index.html", "text/html"), "/layout.css": ("layout.css", "text/css"),
         "/editor.js": ("editor.js", "text/javascript"), "/fields.js": ("fields.js", "text/javascript"),
         "/prefab.js": ("prefab.js", "text/javascript"),
         "/axis-math.js": ("axis-math.js", "text/javascript"),
         "/axes.js": ("axes.js", "text/javascript"),
         "/tools.js": ("tools.js", "text/javascript"), "/panel.css": ("panel.css", "text/css")}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, data, content="application/json", status=200):
        if isinstance(data, dict):
            data = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        if self.path == "/":
            self.send_header("Content-Security-Policy",
                             "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            return self.reply({}, status=403)
        path = urlsplit(self.path).path
        if path in files:
            filename, mime = files[path]
            return self.reply((web / filename).read_bytes(), mime)
        ws = self.server.workspace
        with ws.lock:
            if path == "/state":
                payload, mime = ws.state(), "application/json"
            elif path == "/assets":
                try:
                    graph = Graph(ws.app, ws.library.root, ws.library.assets)
                    payload = report(graph.scan((ws.level, ws.history[ws.cursor])))
                    mime = "text/html"
                except (OSError, ValueError, subprocess.TimeoutExpired) as error:
                    return self.reply({"error": str(error)}, status=400)
            elif path == "/library":
                try:
                    catalog = ws.library.catalog(ws.history[ws.cursor])
                    payload, mime = dict(catalog, revision=ws.revision), "application/json"
                except (OSError, ValueError, subprocess.TimeoutExpired) as error:
                    return self.reply({"error": str(error)}, status=400)
            elif path == "/preview":
                payload, mime = ws.view, "text/html"
            elif path == "/draft":
                payload, mime = ws.history[ws.cursor], "text/plain"
            else:
                return self.reply({}, status=404)
        self.reply(payload, mime)

    def do_POST(self):
        if (self.path != "/action" or self.headers.get("Host") != self.server.host
                or self.headers.get("Origin") != "http://" + self.server.host
                or self.headers.get_content_type() != "application/json"):
            return self.reply({}, status=403)
        ws = self.server.workspace
        try:
            n = int(self.headers.get("Content-Length", "-1"))
            if not 0 < n <= 65536:
                return self.reply({"error": "Invalid edit size"}, status=413)
            data = json.loads(self.rfile.read(n))
            with ws.lock:
                result = ws.update(data)
            self.reply(result)
        except Conflict as error:
            self.reply({"error": str(error)}, status=409)
        except (OSError, ValueError, RecursionError, subprocess.TimeoutExpired) as error:
            self.reply({"error": str(error)}, status=400)


def main():
    parser = argparse.ArgumentParser(prog="tenon edit")
    parser.add_argument("engine", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("file", type=Path)
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--width", type=int, default=768)
    parser.add_argument("--height", type=int)
    args = parser.parse_args()
    h = round(args.width*9/16) if args.height is None else args.height
    if not (0 <= args.port <= 65535 and 160 <= args.width <= 1920 and 90 <= h <= 1080):
        parser.error("expected port 0..65535 and resolution 160x90 to 1920x1080")
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.host = "127.0.0.1:" + str(server.server_port)
        server.workspace = Workspace(args.engine, args.file, args.width, h)
        print("Tenon editor   http://" + server.host + "/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        sys.exit(f"Tenon: {error}")
