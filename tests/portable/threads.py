"""Check isolated and ordinary HTTP, offline HTML, fallback, ray frames and photography."""
import contextlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading

source = Path(__file__).resolve()
root = source.parents[2]
app = Path(sys.argv[1]).resolve()


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def command(*args, fail=False):
    result = subprocess.run(args, cwd=tmp, text=True, env=env, timeout=290)
    assert (result.returncode != 0) == fail, args


def browser(folder, offline):
    if not shutil.which("node") or not shutil.which(env.get("CHROME", "google-chrome")):
        print("Missing browser, packaging checks only")
        return
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Static, directory=folder)) as raw, \
            contextlib.ExitStack() as stack:
        threading.Thread(target=raw.serve_forever, args=(.05,), daemon=True).start()
        stack.callback(raw.shutdown)
        plain = f"http://127.0.0.1:{raw.server_port}/"
        p = subprocess.Popen([sys.executable, "-B", root / "portable/serve.py", folder, "--port", "0"],
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, text=True)
        try:
            url = p.stdout.readline().strip().split()[-1]
            command("node", source.with_suffix(".mjs"), url, offline, plain)
        finally:
            p.terminate()
            p.wait(timeout=4)


with tempfile.TemporaryDirectory(prefix="tenon-worker-") as temp:
    tmp = Path(temp)
    env = dict(os.environ)
    env.pop("TENON_WEB_WORKERS", None)
    game = tmp / "My project"
    command(app, "init", game)
    # Keep WASI's stdio constructors linked. Workers must never run them.
    (game / "assets").mkdir(exist_ok=True)
    shutil.copyfile(root / "samples/library/props/Beacon_L2.glb", game / "assets/beacon.glb")
    code = game / "game.bid"
    init = """    var begin(options) => {
        const path=import("tenon.engine.assets.library").project()+"/beacon.glb";
        var sample=import("tenon.engine.assets.gltf").Import(path);
        if (sample.error!="") return false;
        sample.scene.release();"""
    code.write_text(code.read_text().replace("    var begin(options) => {", init))
    setup = game / "tenon.workers"
    setup.write_text("9\n")
    command(app, "build", game, "--target", "web", fail=True)
    setup.write_text("4\n")
    env["TENON_WEB_BUNDLES"] = "1"
    export = [app, "package", game, "--target", "web", "-o"]
    folder, offline = tmp / "Web release", tmp / "Offline game.html"
    command(*export, folder)
    command(*export, offline)
    assert (folder / "game.parallel.wasm").read_bytes()[:4] == b"\0asm"
    assert "tenon-workers" in (folder / "index.html").read_text()
    slots = (folder / "pages/index.txt").read_text().splitlines()
    assert slots and all(p.endswith(".tnb") and (folder / "pages" / p).is_file() for p in slots)
    env.pop("TENON_WEB_BUNDLES")
    setup.write_text("1\n")
    command(app, "build", game, "--target", "web", "--release")
    assert not (game / "build/web/game.parallel.wasm").exists()
    assert "tenon-workers" not in (game / "build/web/index.html").read_text()
    assert not (game / "build/web/pages/index.txt").read_text()
    shutil.rmtree(game)
    browser(folder, offline)
