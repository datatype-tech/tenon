"""Serve a local release panel for a single project selected on the command line."""
import argparse
from contextlib import suppress
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import re
import signal
import subprocess
import sys
from urllib.parse import quote, unquote, urlsplit

from jobs import Busy
from project import Project

WEB = Path(__file__).resolve().parent
sys.path.insert(0, str(WEB.parent))
from assets import Graph, report  # noqa: E402
import packs  # noqa: E402
from ide import routes, preview  # noqa: E402

FILES = {"/": WEB / "index.html", "/studio.css": WEB / "studio.css", "/tasks.css": WEB / "tasks.css",
         "/mark.svg": WEB.parents[1] / "portable/web/mark.svg",
         "/packs.js": WEB / "packs.js", "/packs.css": WEB / "packs.css",
         "/move.js": WEB / "move.js", "/studio.js": WEB / "studio.js", "/results.js": WEB / "results.js"}
for name in ("index.html", "frames.css", "timing.js", "pacing.js", "trace.js", "timeline.js", "tile-users.js", "tiles.js", "details.js", "pacing-view.js", "viewer.js"):
    FILES["/frames/" + name] = WEB.parent / "frames" / name


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        super().end_headers()

    def reply(self, content, mime="application/json", status=200):
        if not isinstance(content, bytes):
            content = json.dumps(content, ensure_ascii=False).encode("utf8")
        with suppress(BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

    def transfer(self, file, preview):
        size = file.stat().st_size
        start, end, status = 0, size-1, 200
        requested = self.headers.get("Range")
        movie = file.suffix in (".mp4", ".webm")
        if requested and movie:
            match = re.fullmatch(r"bytes=(\d{1,18})-(\d{0,18})", requested)
            if not match:
                return self.reply({}, status=416)
            start = int(match[1])
            if match[2]:
                end = min(end, int(match[2]))
            if start > end:
                return self.reply({}, status=416)
            status = 206
        with file.open("rb") as stream:
            stream.seek(start)
            self.send_response(status)
            if status == 206:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            if movie:
                self.send_header("Accept-Ranges", "bytes")
            mime = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
            self.send_header("Content-Type", mime)
            if preview and file.suffix == ".html":
                self.send_header("Content-Security-Policy", "sandbox allow-scripts allow-downloads")
            elif not (preview and (movie or file.suffix == '.png')):
                self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + quote(file.name))
            remaining = end - start + 1
            self.send_header("Content-Length", str(remaining))
            self.end_headers()
            while remaining:
                block = stream.read(min(remaining, 262144))
                if not block:
                    break
                self.wfile.write(block)
                remaining -= len(block)

    def do_GET(self):
        project = self.server.project
        if self.headers.get("Host") != self.server.host:
            return self.reply({}, status=403)
        url = urlsplit(self.path)
        path = url.path
        try:
            if path.startswith("/editor/"):
                return routes.get(self, project, url)
            if path in FILES:
                file = FILES[path]
                return self.reply(file.read_bytes(), mimetypes.guess_type(file.name)[0])
            if path == "/assets":
                graph = Graph(project.app, project.root, project.root / "assets")
                return self.reply(report(graph.scan()), "text/html; charset=utf-8")
            if path == "/packs/items":
                return self.reply(packs.items(project))
            if path == "/resources":
                return self.reply(project.resources())
            if path == "/project":
                return self.reply(project.about())
            if path == "/state":
                return self.reply(project.jobs.state())
            if cover := re.fullmatch(r"/cover/(\d{1,5})[.]png", path):
                return self.reply(project.cover(int(cover[1])), "image/png")
            if link := re.fullmatch(r"/files/([^/]+)/([^/]+)", path):
                file = project.product(link[1], unquote(link[2]))
                if file:
                    return self.transfer(file, url.query == "preview")
            self.reply({}, status=404)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            self.reply({"error": str(error)}, status=400)

    def do_POST(self):
        uploading = self.path in ("/packs/preview", "/packs/import")
        mime = "application/zip" if uploading else "application/json"
        if urlsplit(self.path).path in ("/editor/api/upload", "/editor/api/folder", "/editor/api/team-inbox"):
            mime = "application/octet-stream"
        if (self.headers.get("Host") != self.server.host or
                self.headers.get("Origin") != "http://" + self.server.host or
                self.headers.get_content_type() != mime):
            return self.reply({}, status=403)
        project = self.server.project
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if self.path.startswith("/editor/api/"):
                return routes.post(self, project, length)
            if uploading:
                return packs.upload(self, project, length)
            if not 0 < length <= (1048576 if self.path in ("/packs/export", "/run") else 8192):
                return self.reply({}, status=413)
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("Expected a JSON object")
            if self.path == "/run":
                return self.reply(project.jobs.start(data))
            if self.path == "/cancel" and isinstance(data.get("id"), str):
                project.jobs.stop(data["id"])
                return self.reply(project.jobs.state())
            if self.path == "/packs/export":
                return packs.download(self, project, data)
            if self.path == "/move":
                return self.reply(project.move(data))
            if self.path == "/edit":
                return self.reply({"url": project.edit(data.get("level"))})
            self.reply({}, status=404)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Busy as error:
            self.reply({"error": str(error)}, status=409)
        except (OSError, ValueError, RecursionError, subprocess.SubprocessError) as error:
            self.reply({"error": str(error)}, status=400)


def main():
    parser = argparse.ArgumentParser(prog="tenon studio")
    parser.add_argument("engine", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("project", type=Path)
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("expected port 0..65535")
    run(args)

def run(args, editor=False):
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.host = "127.0.0.1:" + str(server.server_port)
        server.project = Project(args.engine, args.project)
        signal.signal(signal.SIGTERM, signal.default_int_handler)
        try:
            label = "Tenon editor" if editor else "Tenon studio"
            page = "/editor/" if editor else "/"
            if editor and getattr(args, "lang", "zh") == "en":
                page += "?lang=en"
            print(label + "   http://" + server.host + page, flush=True)
            server.serve_forever()
        finally:
            preview.close(server)
            server.project.close()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(f"Tenon: {error}")
