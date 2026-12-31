"""Compile the full streaming world, whose game object used to exceed the browser parameter limit."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile

app = Path(sys.argv[1]).resolve()
root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "portable"))
from wasm_limits import check_signatures  # noqa: E402


with tempfile.TemporaryDirectory(prefix="tenon-cloister-") as folder:
    work = Path(folder)
    game = work / "World"
    env = dict(os.environ, TENON_WEB_WORKERS="auto", TENON_WEB_BUNDLES="1")
    subprocess.run([app, "init", game, "--template", "cloister"], cwd=work, env=env, check=True)
    subprocess.run([app, "build", game, "--target", "web", "--release"], cwd=work, env=env, check=True)
    output = work / "cloister"
    (game / "build/web").rename(output)
    players = [output / name for name in ("game.wasm", "game.parallel.wasm")]
    for player in players:
        check_signatures(player)
    node = shutil.which("node")
    if node:
        subprocess.run([node, root / "tools/preview/check_wasm.mjs", work, *players], cwd=work, check=True)
        if os.environ.get("CHROME") or shutil.which("google-chrome") or shutil.which("chromium"):
            subprocess.run([node, root / "tests/portable/gallery.mjs", work, "cloister"],
                           cwd=work, check=True, env=env)
