"""Local preview of the built files only, never a project directory."""
import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class Preview(SimpleHTTPRequestHandler):
    def send_head(self):
        name = urlsplit(self.path).path
        if name not in ("/", "/index.html", "/player.js", "/player.css", "/controls.js",
                        "/host.js", "/gpu.js", "/layers.js", "/replays.js",
                        "/pad.js", "/text.js", "/game.wasm"):
            return self.send_error(404)
        path = root / (name[1:] if name != "/" else "index.html")
        if path.is_symlink() or not path.is_file():
            return self.send_error(404)
        self.path = "/" + path.name
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("directory", type=Path)
    p.add_argument("--port", type=int, default=8000)
    a = p.parse_args()
    if not 0 <= a.port <= 65535:
        p.error("port must be in [0,65535]")
    root = a.directory.resolve()
    try:
        with ThreadingHTTPServer(("127.0.0.1", a.port),
             lambda *args: Preview(*args, directory=str(root))) as server:
            print(f"Tenon  http://127.0.0.1:{server.server_port}/", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as error:
        p.error(str(error))
