"""Boot the static, no-write Editor with its two independent Wasm entry points."""
from functools import partial
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import zipfile
import subprocess
import sys
import tempfile
import threading

from common import EXE, ROOT


class Tour(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        script = "'self' 'wasm-unsafe-eval'" if self.path.startswith("/game/") else "'self'"
        self.send_header("Content-Security-Policy", f"default-src 'self'; script-src {script}; "
                         "worker-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; "
                         "media-src 'self' blob:; font-src 'self' blob: data:; object-src 'none'")
        super().end_headers()


def check():
    node, chrome = sys.argv[2:]
    with tempfile.TemporaryDirectory(prefix="tenon-static-ide-") as tmp:
        root = Path(tmp) / "Tour"
        subprocess.run([sys.executable, "-B", ROOT / "tools/editor/sample.py", EXE, root], check=True, timeout=320)
        driver = ROOT / "tests/portable/ide_sample.mjs"
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(Tour, directory=str(root))) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                url = f"http://127.0.0.1:{server.server_port}/"
                env = os.environ.copy()
                env.setdefault("CHROME", chrome)
                subprocess.run([node, driver, url], check=True, timeout=360, env=env)
                subprocess.run([node, driver.with_name("ide_projects.mjs"), url, tmp], check=True, timeout=180, env=env)
                reopened = Path(tmp) / "reopened"
                with zipfile.ZipFile(Path(tmp) / "Gallery.zip") as archive:
                    assert archive.testzip() is None
                    assert set(archive.namelist()) == {"main.bid", "game.bid", "bid.mod", "tenon.assets",
                                                       "assets/", "assets/Stage.tnm"}
                    assert b"entity Opal" in archive.read("assets/Stage.tnm")
                    archive.extractall(reopened)
                subprocess.run([EXE, "check", reopened], check=True, timeout=60)
                rehearsed = Path(tmp) / "Rehearsal"
                with zipfile.ZipFile(Path(tmp) / "Rehearsal.zip") as archive:
                    assert archive.testzip() is None
                    assert json.loads(archive.read("assets/Courier.tnam"))["entry"] == "Jump"
                    assert archive.read("assets/Courier.glb") == (ROOT / "samples/library/characters/Courier_L2.glb").read_bytes()
                    archive.extractall(rehearsed)
                subprocess.run([EXE, "check", rehearsed], check=True, timeout=60)
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    check()
