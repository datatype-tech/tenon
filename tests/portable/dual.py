"""Check four-axis control parity across the project compiler, players and browser."""
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile

source = Path(__file__).resolve()
cli = Path(sys.argv[1]).resolve()
move = "Dual | 45 ticks | 27014325"
branch = "Dual | 45 ticks | 900477309"


def run(*cmd):
    p = subprocess.run(cmd, cwd=root, env=env, text=True, capture_output=True, timeout=240)
    assert p.returncode == 0, (cmd, p.stdout, p.stderr)
    return p.stdout + p.stderr


def window(target, *args):
    if (shutil.which("xvfb-run") and shutil.which("xauth") and
            Path("/usr/lib/x86_64-linux-gnu/libXtst.so.6").exists()):
        print(run("env", "TENON_PRIVATE_XVFB=1", "xvfb-run", "-a", sys.executable, "-B",
                  source.with_name("dual_mouse.py"), target, *args))


with tempfile.TemporaryDirectory(prefix="tenon-dual-") as work:
    root = Path(work)
    env = dict(os.environ, WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(root / "wine"))
    game = root / "View"
    run(cli, "init", game)
    shutil.copyfile(source.with_suffix(".bid"), game / "game.bid")
    (game / "assets").mkdir(exist_ok=True)
    buttons = [
        {"id": "Guard", "tab": 2, "type": "button", "action": "guard", "x": 152, "y": 8, "w": 50, "h": 24},
        {"id": "Jump", "tab": 3, "type": "button", "action": "jump", "x": 8, "y": 8, "w": 50, "h": 24},
        {"id": "Dash", "tab": 1, "type": "button", "action": "dash", "x": 80, "y": 8, "w": 50, "h": 24}]
    (game / "assets/tenon.hud.json").write_text(json.dumps({"version": 1, "widgets": buttons}))
    profile = {"version": 1, "bindings": [["Space", "pause"], ["PadCross", "left"]]}
    (game / "assets/tenon.controls.json").write_text(json.dumps(profile))
    for target in ("linux-live", "windows", "linux", "web"):
        run(cli, "build", game, "--release", "--target", target)
    build = game/"build"
    exe = build/"linux-live/game"
    full = build/"game"
    opts = ["--headless", "--width", "240", "--height", "135", "--rays", "128",
            "--no-audio", "--stride", "15", "--renderer", "software"]
    output = run(exe, *opts, "--demo", "--ticks", "45", "--trace", "script.json",
                 "--watch", "step:tick==15", "--record", "a.tnr")
    assert move in output, output
    events = json.loads((root/"script.json").read_text())["traceEvents"]
    sample = next(e["args"]["script"] for e in events if e["cat"] == "tenon.script")
    fields = sample["values"]
    assert sample["tick"] == 15 and fields["turn"] > .8 and fields["pitch"] < -.29 and fields["fire"]
    assert move in run(full, "--headless", "--width", "160", "--height", "90", "--backend", "cpu",
                       "--quality", "live", "--fps", "4", "--frames", "3", "--demo", "--record",
                       "b.tnr", "-o", "view.png")
    tape = (root/"a.tnr").read_bytes()
    assert tape.startswith(b"TENON 5 60\n") and tape == (root/"b.tnr").read_bytes()
    assert move in run(exe, *opts, "--ticks", "45", "--replay", "a.tnr")
    assert branch in run(exe, *opts, "--ticks", "18", "--resume", "a.tnr",
                         "--resume-tick", "27", "--record", "branch.tnr")
    assert branch in run(exe, *opts, "--ticks", "45", "--replay", "branch.tnr")
    window("linux", exe)
    window("native", full)
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        win = build/"windows/game.exe"
        assert branch in run("xvfb-run", "-a", wine, win, *opts, "--ticks", "45", "--replay", "branch.tnr")
        window("windows", wine, win)
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        print(run("node", source.with_suffix(".mjs"), build/"web"))
