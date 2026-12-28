"""Local preview of the built files only, never a project directory."""
import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import chunks


RUNTIME = set(Path(__file__).with_name("web-files.txt").read_text().splitlines())
ALLOWED = {"/" + name for name in RUNTIME} | {"/", "/game.wasm", "/game.parallel.wasm"}


class Preview(SimpleHTTPRequestHandler):
    def send_head(self):
        name = urlsplit(self.path).path
        if name not in ALLOWED:
            return self.send_error(404)
        path = root / (name[1:] if name != "/" else "index.html")
        if path.is_symlink() or path.parent.is_symlink() or not path.is_file():
            return self.send_error(404)
        self.path = name if name != "/" else "/index.html"
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        if (root / "game.parallel.wasm").is_file():
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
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
        ALLOWED.update("/pages/" + p.name for p in chunks.files(root))
        with ThreadingHTTPServer(("127.0.0.1", a.port),
             lambda *args: Preview(*args, directory=str(root))) as server:
            print(f"Tenon  http://127.0.0.1:{server.server_port}/", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError) as error:
        p.error(str(error))
