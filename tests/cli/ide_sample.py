"""Boot the static, no-write Editor with its two independent Wasm entry points."""
from functools import partial
import array
import json
import shutil
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import platform
from pathlib import Path
import zipfile
import subprocess
import sys
import tempfile
import threading

from common import EXE, ROOT


def paged(node, driver, url, tmp, env):
    """Check the actual archive produced by the offline worker against the native encoder."""
    folder = Path(tmp) / "Paged"
    folder.mkdir()
    subprocess.run([node, driver.with_name("ide_page_bake.mjs"), url, folder], check=True, timeout=210, env=env)
    archives = list(folder.glob("*.zip"))
    assert len(archives) == 1
    source = ROOT / "samples/meridian/assets/marble_bust_01/marble_bust_01.gltf"
    native = folder / "Study.tvg"
    subprocess.run([EXE, "cluster", source, "--part", "0", "-o", native], check=True, timeout=60)
    with zipfile.ZipFile(archives[0]) as bundle:
        assert bundle.testzip() is None
        assert bundle.read("assets/Study.tvg") == native.read_bytes()
        assert b'Study.tvg' in bundle.read("assets/Atrium.tnm")


def check_movie(root):
    tool = os.environ.get("TENON_FFMPEG") or shutil.which("ffmpeg")
    if not tool:
        return
    base = Path(root) / "Rehearsal"
    for suffix in (".webm", ".mp4"):
        movie = base.with_suffix(suffix)
        if not movie.exists():
            continue
        read = [tool, "-loglevel", "error", "-i", movie]
        frames = subprocess.check_output([*read, "-an", "-f", "rawvideo", "-pix_fmt", "gray", "-"])
        assert len(frames) == 320 * 180 * 12 and len(set(frames)) > 150
        if suffix == ".webm":
            audio = array.array("h", subprocess.check_output(
                [*read, "-vn", "-ac", "1", "-ar", "48000", "-f", "s16le", "-"]))
            # Opus packets may pad the end of the track. Check the onset, not padded length.
            assert 2990 <= next(i for i, v in enumerate(audio) if v > 900) <= 3010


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
    """Use the exact packaged assets when a fourth argument supplies a desktop distribution."""
    node, chrome = sys.argv[2:4]
    with tempfile.TemporaryDirectory(prefix="tenon-static-ide-") as tmp:
        if len(sys.argv) == 5:
            root = Path(sys.argv[4]).resolve(strict=True)
        else:
            root = Path(tmp) / "Tour"
            subprocess.run([sys.executable, "-B", ROOT / "tools/editor/sample.py", EXE, root], check=True, timeout=650)
            if platform.machine() == "x86_64" and shutil.which("x86_64-linux-gnu-gcc"):
                from ide_desktop import build
                build(root, "linux")
        driver = ROOT / "tests/portable/ide_sample.mjs"
        for solver in ("effects_wasm.mjs", "physics_wasm.mjs", "balance_wasm.mjs", "match_wasm.mjs", "paged_wasm.mjs"):
            subprocess.run([node, driver.with_name(solver), EXE, root / "game"],
                           check=True, timeout=60)
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(Tour, directory=str(root))) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                url = f"http://127.0.0.1:{server.server_port}/"
                env = os.environ.copy()
                env.setdefault("CHROME", chrome)
                layout = "paged" if (root / "resources").is_dir() else "compact"
                subprocess.run([node, driver.with_name("ide_storage.mjs"), url], check=True, timeout=90, env=env)
                subprocess.run([node, driver.with_name("ide_pages.mjs"), url, layout], check=True, timeout=140, env=env)
                subprocess.run([node, driver, url], check=True, timeout=360, env=env)
                subprocess.run([node, driver.with_name("ide_fx_sample.mjs"), url], check=True, timeout=150, env=env)
                subprocess.run([node, driver.with_name("ide_lantern.mjs"), url, "tour"], check=True, timeout=180, env=env)
                subprocess.run([node, driver.with_name("ide_templates.mjs"), url, "", "crossing,starter"],
                               check=True, timeout=300, env=env)
                subprocess.run([node, driver.with_name("ide_projects.mjs"), url, tmp], check=True, timeout=360, env=env)
                subprocess.run([node, driver.with_name("ide_sound.mjs"), url, "tour"], check=True, timeout=160, env=env)
                subprocess.run([node, driver.with_name("ide_navmesh.mjs"), url, "tour"], check=True, timeout=150, env=env)
                paged(node, driver, url, tmp, env)
                check_movie(tmp)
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
                    bindings = json.loads(archive.read("assets/tenon.controls.json"))
                    picture = json.loads(archive.read("assets/tenon.graphics.json"))
                    assert picture["dlss"] == "prefer" and picture["width"] == 480 and picture["rays"] == 216
                    widgets = json.loads(archive.read("assets/tenon.hud.json"))["widgets"]
                    assert widgets[4]["value"] == .42 and widgets[5]["action"] == "dash"
                    assert bindings["bindings"] == [["U", "jump"], ["PadSquare", "jump"]]
                    assert json.loads(archive.read("assets/Courier.tnam"))["entry"] == "Jump"
                    assert archive.read("assets/Courier.glb") == (ROOT / "samples/library/characters/Courier_L2.glb").read_bytes()
                    archive.extractall(rehearsed)
                subprocess.run([EXE, "check", rehearsed], check=True, timeout=60)
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    check()
