"""Exercise a shipped game's runtime across two separate launches."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from PIL import Image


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
        default = word == "upgraded"
        options = [] if default else ["--width", "240", "--height", "135", "--rays", "128",
                                     "--aa", "off", "--filter", "off", "--anisotropy", "1"]
        log = run(*cmd, "--headless", *options,
                  "--ticks", "2", "--stride", "1", "--no-audio", "--save-dir", target,
                  "--renderer", "software", "--capture", f"{target}-{word}.png",
                  "--trace", f"{target}-{word}.json", "--watch",
                  "step:tick==2" if default else "logic.Counter:var.ticks==2")
        with Image.open(root / f"{target}-{word}.png") as img:
            assert img.size == ((320, 180) if default else (240, 135))
            # A monochrome display pass must never desaturate the game's interface.
            assert img.getpixel((7, 9))[:3] == (13, 87, 164)
            assert img.getpixel((35, 9))[:3] == (171, 69, 40)
        events = json.loads((root / f"{target}-{word}.json").read_bytes())["traceEvents"]
        trace = next(e["args"] for e in events if e["name"] == "trace")
        actual = [trace[k] for k in ("width", "height", "rays", "aa", "filter", "anisotropy")]
        assert actual == ([320, 180, 159, "fxaa", "mono", 8] if default else [240, 135, 128, "off", "off", 1]), actual
        marks = [e["args"] for e in events if e["cat"] == "tenon.script"]
        assert len(marks) == 1 and marks[0]["frame"] == 1 and marks[0]["script"]["tick"] == 2, marks
        if not default:
            script = marks[0]["script"]
            assert script["point"] == "logic.Counter" and script["values"]["next"] == "Look"
            assert script["values"]["var.ticks"] == 2
        assert "Adventure | " + word in log, log
        assert json.loads((root / target / "adventure.json").read_bytes()) == expected


with tempfile.TemporaryDirectory(prefix="tenon-progress-") as work:
    root = Path(work)
    game = root / "Adventure"
    run(cli, "init", game)
    shutil.copyfile(source.with_suffix(".bid"), game / "game.bid")
    flight = (source.parent.parent / "bid/flight.bid").read_text()
    (game / "probe.bid").write_text(flight.replace('import("engine.', 'import("tenon.engine.'))
    actor = source.parents[2] / "samples/library/characters/Courier_L2.glb"
    run(cli, "meshpack", actor, "-o", game / "assets/Courier.glb")
    (game / "tenon.assets").write_text("timelines/Courier.tnam\n"
                                       "levels/Courtyard.tnav\nlevels/Mezzanine.tnav\ngame/audio/lantern.ogg\ngame/audio/steam.wav\n")
    profile = {"version": 1, "bindings": [["Q", "left"], ["U", "jump"], ["A", "none"]],
               "touch": [["primary", "jump", "U", "Jump high"]]}
    (game / "assets/tenon.controls.json").write_text(json.dumps(profile))
    graphics = {"version": 1, "width": 320, "rays": 159, "aa": "fxaa", "anisotropy": 8,
                "dlss": "prefer", "filter": "mono", "strength": 100}
    (game / "assets/tenon.graphics.json").write_text(json.dumps(graphics))
    logic = {"version": 1, "nodes": [
        {"id": "Frame", "op": "event", "key": "tick", "next": "Counter"},
        {"id": "Counter", "op": "add", "key": "ticks", "value": 1, "next": "Look"},
        {"id": "Look", "op": "call", "key": "Sensitivity", "field": "look", "value": 2, "next": "Aim"},
        {"id": "Aim", "op": "command", "key": "pitch", "source": "look"},
        {"id": "Sensitivity", "op": "function", "key": "ticks", "input": "axis", "output": "axis", "next": "Scale"},
        {"id": "Scale", "op": "multiply", "scope": "Sensitivity", "key": "ticks", "value": 0.375, "next": "Result"},
        {"id": "Result", "op": "return", "scope": "Sensitivity", "source": "ticks"}]}
    (game / "assets/tenon.logic.json").write_text(json.dumps(logic))
    behavior = {"version": 1, "root": "Plan", "blackboard": {"ticks": 0, "count": 0},
                "inputs": {"ticks": "logic.ticks"},
                "nodes": [{"id": "Plan", "op": "sequence", "children": ["Count", "Walk"]},
                          {"id": "Count", "op": "add", "key": "count", "value": 1},
                          {"id": "Walk", "op": "task"}]}
    (game / "assets/tenon.behavior.json").write_text(json.dumps(behavior))
    hud = {"version": 1, "widgets": [
        {"type": "meter", "id": "Health", "w": 80, "h": 16, "x": 10, "y": 10, "value": 0.5,
         "color": "#0d57a4", "track": "#ab4528"},
        {"type": "button", "id": "Sprint", "w": 70, "h": 24, "anchor": "br", "x": -6, "y": -6,
         "action": "dash", "text": "冲刺", "en": "Dash"}]}
    (game / "assets/tenon.hud.json").write_text(json.dumps(hud, ensure_ascii=False))
    for target in ("linux-live", "web", "windows"):
        run(cli, "build", game, "--target", target, "--release")
    release = (game / "build").rename(root / "Adventure moved")
    for target in ("linux-live", "windows", "web"):
        assert (release / target / "licenses/meshoptimizer.txt").is_file()
    shutil.rmtree(game)
    play("linux", release / "linux-live/game")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        play("windows", "xvfb-run", "-a", wine, release / "windows/game.exe")
    if shutil.which("xvfb-run") and shutil.which("xauth") and Path("/usr/lib/x86_64-linux-gnu/libXtst.so.6").exists():
        runner = ["env", "TENON_PRIVATE_XVFB=1", "xvfb-run", "-a", sys.executable, "-B",
                  source.with_name("script_keys.py")]
        run(*runner, release / "linux-live/game")
        if Path(wine).is_file():
            run(*runner, wine, release / "windows/game.exe")
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        print(run("node", source.with_suffix(".mjs"), release / "web"))
