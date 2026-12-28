"""Exercise a shipped game's runtime across two separate launches."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


cli = Path(sys.argv[1]).resolve()
source = Path(__file__).resolve()
old = {"version": 1, "data": {"hp": 68}}
current = {"version": 3, "data": {"health": 68, "level": "港口"}, "previous": old}


def run(*cmd):
    env = dict(os.environ, WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(root / "wine"))
    p = subprocess.run(cmd, cwd=root, capture_output=True, env=env, text=True, timeout=260)
    assert p.returncode == 0, (cmd, p.returncode, p.stdout, p.stderr)
    return p.stdout


def play(target, *cmd):
    for word, expected in (("upgraded", current), ("restored", old)):
        log = run(*cmd, "--headless", "--width", "240", "--height", "135", "--rays", "128",
                  "--ticks", "2", "--stride", "1", "--no-audio", "--save-dir", target,
                  "--renderer", "software")
        assert "Adventure | " + word in log, log
        assert json.loads((root / target / "adventure.json").read_bytes()) == expected


with tempfile.TemporaryDirectory(prefix="tenon-progress-") as work:
    root = Path(work)
    game = root / "Adventure"
    run(cli, "init", game)
    shutil.copyfile(source.with_suffix(".bid"), game / "game.bid")
    (game / "tenon.assets").write_text("library/characters/Courier_L2.glb\ntimelines/Courier.tnam\nlevels/Courtyard.tnav\n")
    for target in ("linux-live", "web", "windows"):
        run(cli, "build", game, "--target", target, "--release")
    release = (game / "build").rename(root / "Adventure moved")
    shutil.rmtree(game)
    play("linux", release / "linux-live/game")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        play("windows", "xvfb-run", "-a", wine, release / "windows/game.exe")
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        print(run("node", source.with_suffix(".mjs"), release / "web"))
