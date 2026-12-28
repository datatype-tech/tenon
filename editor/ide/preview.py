"""Run the game's own HTML on a distinct loopback origin with no editor APIs."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import mimetypes
from pathlib import Path
import re
import secrets
import shutil
import threading
from urllib.parse import urlsplit

from jobs import Busy
from .files import SDK

RUNTIME = {"game.wasm"}
if (SDK / "portable/web-files.txt").is_file():
    RUNTIME.update((SDK / "portable/web-files.txt").read_text().splitlines())
BRIDGE = Path(__file__).with_name("bridge.js")


class Game(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        s = self.server
        path = urlsplit(self.path).path
        if self.headers.get("Host") != s.host or not path.startswith(s.base):
            return self.send_error(404)
        name = path[len(s.base):] or "index.html"
        path = s.root / name
        if name == "bridge.js":
            path = BRIDGE
        elif name not in RUNTIME and not re.fullmatch(r"pages/[0-9a-f]{64}\.tpg", name):
            return self.send_error(404)
        if path.resolve() != path or not path.is_file():
            return self.send_error(404)
        try:
            with path.open("rb") as stream:
                content = None
                if name == "index.html":
                    html = stream.read()
                    tag = f'<script src="bridge.js" data-ide="{s.ide}"></script>'.encode()
                    content = re.sub(rb"</head\s*>", tag + b"</head>", html, count=1, flags=re.I)
                self.send_response(200)
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Type", mimetypes.guess_type(name)[0] or "application/octet-stream")
                self.send_header("Content-Length", str(len(content) if content is not None else path.stat().st_size))
                self.send_header("Cross-Origin-Opener-Policy", "same-origin")
                self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
                self.send_header("Cross-Origin-Resource-Policy", "cross-origin" if name == "index.html" else "same-origin")
                self.send_header("Content-Security-Policy", f"frame-ancestors {s.ide}")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Referrer-Policy", "no-referrer")
                self.end_headers()
                if content is not None:
                    self.wfile.write(content)
                else:
                    shutil.copyfileobj(stream, self.wfile, length=262144)
        except (ConnectionResetError, BrokenPipeError):
            pass


def runtime(server, key):
    project = server.project
    with project.jobs.lock:
        job = project.jobs.job
        if job.get("target") != "preview" or job["state"] != "done" or job["id"] != key:
            raise Busy("请先构建当前项目")
        game = getattr(server, "game", None)
        if not game:
            game = ThreadingHTTPServer(("127.0.0.1", 0), Game)
            game.root = project.root / "build/web"
            game.host = "127.0.0.1:" + str(game.server_port)
            game.ide = "http://" + server.host
            game.base = "/" + secrets.token_urlsafe(18) + "/"
            threading.Thread(target=game.serve_forever, daemon=True).start()
            server.game = game
        return {"url": "http://" + game.host + game.base}


def close(server):
    if game := getattr(server, "game", None):
        game.shutdown()
        game.server_close()
