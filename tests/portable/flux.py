"""Verify the shooter in both automatic play and a touch-driven browser session."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

cli = Path(sys.argv[1]).resolve()
root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root/"portable"))
from wasm_limits import check_signatures  # noqa: E402

with tempfile.TemporaryDirectory(prefix="tenon-flux-") as folder:
    work = Path(folder)
    project = work/"Flux Core"
    env = dict(os.environ, TENON_WEB_WORKERS="auto", TENON_WEB_BUNDLES="1")
    subprocess.run([cli, "init", project, "--template", "flux"], cwd=work, env=env, check=True)
    subprocess.run([cli, "build", project, "--target", "web"], cwd=work, env=env, check=True)
    output = work/"flux"
    (project/"build/web").rename(output)
    players = [output/"game.wasm", output/"game.parallel.wasm"]
    for player in players:
        check_signatures(player)
    node = shutil.which("node")
    if node:
        subprocess.run([node, root/"tools/preview/check_wasm.mjs", work, *players], cwd=work, check=True)
        chrome = env.get("CHROME") or shutil.which("google-chrome") or shutil.which("chromium")
        if chrome:
            env["CHROME"] = chrome
            subprocess.run([node, root/"tests/portable/gallery.mjs", work, "flux"], cwd=work, env=env, check=True)
            subprocess.run([node, root/"tests/portable/flux.mjs", output], cwd=work, env=env, check=True)
