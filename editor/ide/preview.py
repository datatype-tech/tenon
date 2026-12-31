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
from .peers import Peers, receive

RUNTIME = {"game.wasm", "game.parallel.wasm"}
if (SDK / "portable/web-files.txt").is_file():
    RUNTIME.update((SDK / "portable/web-files.txt").read_text().splitlines())
BRIDGE = Path(__file__).with_name("bridge.js")


class Game(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
    timeout = 8

    def log_message(self, *args):
        pass

    def do_POST(self):
        server = self.server
        base, _, lab = server.route
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        match = re.fullmatch(re.escape(base) + r"__room/([1-4])", self.path)
        if not lab or not match or host != server.host or origin != "http://" + server.host:
            return self.send_error(404)
        try:
            receive(self, lab, int(match[1]) - 1)
        except (ConnectionError, TimeoutError):
            self.close_connection = True

    def do_GET(self):
        s = self.server
        path = urlsplit(self.path).path
        base, root, lab = s.route
        if self.headers.get("Host") != s.host or not path.startswith(base):
            return self.send_error(404)
        name = path[len(base):] or "index.html"
        path = root / name
        if name == "bridge.js":
            path = BRIDGE
        elif name not in RUNTIME and not re.fullmatch(r"pages/[0-9a-f]{64}\.(?:tpg|tnb)", name):
            return self.send_error(404)
        if path.resolve() != path or not path.is_file():
            return self.send_error(404)
        try:
            with path.open("rb") as stream:
                content = None
                if name == "index.html":
                    html = stream.read()
                    tag = f'<script src="bridge.js" data-ide="{s.ide}"></script>'.encode()
                    if lab:
                        tag += b'<style>main{width:min(100%,calc(100dvh * var(--ratio)))!important;min-width:0!important}'
                        tag += b'header,footer{display:none!important} .viewport{border-radius:0!important}</style>'
                    content = re.sub(rb"</head\s*>", tag + b"</head>", html, count=1, flags=re.I)
                elif name == "network.js" and lab:
                    content = BRIDGE.with_name("preview-network.js").read_bytes() + b"\n" + stream.read()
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


def runtime(server, key, peers=None):
    project = server.project
    with project.jobs.lock:
        job = project.jobs.job
        if job.get("target") != "preview" or job["state"] != "done" or job["id"] != key:
            raise Busy("请先构建当前项目")
        lab = Peers(peers) if peers is not None else None
        game = getattr(server, "game", None)
        if not game:
            game = ThreadingHTTPServer(("127.0.0.1", 0), Game)
            game.host = "127.0.0.1:" + str(game.server_port)
            game.ide = "http://" + server.host
            game.key = None
            game.route = ("", None, None)
        if game.key != key or lab or game.route[2]:
            if previous := game.route[2]:
                previous.close()
            target = "web-debug" if job.get("source_debug") else "web-scene" if job.get("level") else "web"
            root = project.root / "build" / target
            game.route = ("/" + secrets.token_urlsafe(18) + "/", root, lab)
            game.key = key
        if not getattr(server, "game", None):
            threading.Thread(target=game.serve_forever, daemon=True).start()
            server.game = game
        result = {"url": "http://" + game.host + game.route[0]}
        if lab:
            result["session"] = lab.token
        return result


def multiplayer(server, data):
    with server.project.jobs.lock:
        game = getattr(server, "game", None)
        lab = game and game.route[2]
        if not lab or data.get("session") != lab.token:
            raise Busy("多人试玩已结束")
        if data.get("op") == "stop":
            lab.close()
            game.key = None
            game.route = ("/" + secrets.token_urlsafe(18) + "/", game.route[1], None)
            return {"closed": True}
        return lab.monitor(data)


def close(server):
    if game := getattr(server, "game", None):
        if lab := game.route[2]:
            lab.close()
        game.shutdown()
        game.server_close()
