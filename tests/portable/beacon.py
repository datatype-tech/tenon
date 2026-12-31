"""Exercise terrain, foliage and guided character movement in exported packages."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageStat

CLI = Path(sys.argv[1]).resolve()
HERE = Path(__file__).resolve().parent
SUMMARY = "Walk | 600 ticks | 23 steps | 8 waypoints | foot "


def check_walk(text):
    """Movement and input must agree before comparing images."""
    assert SUMMARY in text, text
    coords = [float(x) for x in text.split(SUMMARY)[1].splitlines()[0].split()]
    assert len(coords) == 3 and max(abs(x - y) for x, y in zip(
        coords, (-1.82790, 2.23577, -1.87883))) < .0001, coords


def compare(root, left, right, tolerance):
    with Image.open(root / left) as a, Image.open(root / right) as b:
        assert a.size == b.size == (320, 180)
        rgb = a.convert("RGB")
        assert max(ImageStat.Stat(rgb).stddev) > 18
        differences = ImageChops.difference(rgb, b.convert("RGB"))
        error = max(ImageStat.Stat(differences).mean)
        print(left, right, "largest channel mean absolute error", error)
        assert error <= tolerance, differences.getextrema()


def main(root):
    env = dict(os.environ, SDL_AUDIODRIVER="dummy", WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(root / "wine"))

    def run(*args, extra=None, timeout=300):
        p = subprocess.run(args, text=True, cwd=root, env={**env, **(extra or {})},
                           capture_output=True, timeout=timeout)
        assert p.returncode == 0, (args, p.stdout[-800:], p.stderr[-1600:])
        return p.stdout

    project = root / "灯塔岛"
    run(CLI, "init", project, "--template", "beacon")
    # Restrict a non-colliding layer so navigation still follows the reference walk.
    terrain = project / "assets/Beacon.terrain.json"
    data = json.loads(terrain.read_text(encoding="utf-8"))
    layer = next(row for row in data["scatter"] if row["name"] == "Gorse")
    assert layer["collider"] == "none"
    layer["filter"] = dict(output="Shrubs", nodes=[
        dict(id="Shrubs", op="multiply", a="Patch", b="Bank"),
        dict(id="Patch", op="noise", seed=139, scale=6),
        dict(id="Bank", op="slope", low=2, high=26, fade=5),
    ])
    terrain.write_text(json.dumps(data), encoding="utf-8")
    result = json.loads(run(CLI, "terrain", terrain, "--sample", "0", "0", "--json"))
    shrubs = sum(p["layer"] == data["scatter"].index(layer) for p in result["instances"])
    assert 0 < shrubs < layer["count"], shrubs
    print("Filtered shrubs", shrubs)
    run(CLI, "preflight", project)
    run(CLI, "assets", project, "--strict")
    for target in ("linux-live", "linux", "windows", "web"):
        run(CLI, "build", project, "--release", "--target", target)
    build = project / "build"
    exe = build / "linux-live/game"
    base = ["--headless", "--width", "320", "--height", "180", "--no-audio"]
    options = [*base, "--ticks", "600", "--stride", "120", "--rays", "320", "--aa", "off",
               "--no-hud", "--renderer", "software"]
    check_walk(run(exe, *options, "--demo", "--fx", "2", "--record", "live.tnr",
                   "--capture", "live.png"))
    check_walk(run(exe, *options, "--replay", "live.tnr", "--fx", "1", "--capture", "soft.png"))
    check_walk(run(build / "game", *base, "--demo", "--quality", "live", "--fps", "1",
                   "--frames", "10", "--backend", "cpu", "--record", "full.tnr", "-o", "full.png"))
    assert (root / "live.tnr").read_bytes() == (root / "full.tnr").read_bytes()
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        check_walk(run("xvfb-run", "-a", wine, build / "windows/game.exe", *options, "--fx", "2",
                       "--replay", "live.tnr", "--capture", "windows.png"))
        compare(root, "live.png", "windows.png", .01)
    if shutil.which("node") and shutil.which(env.get("CHROME", "google-chrome")):
        for renderer in ("software", "gpu"):
            if renderer == "gpu" and env.get("TENON_TEST_RENDERER") != "gpu":
                continue
            print(run("node", HERE / "browser.mjs", build / "web", "beacon", root,
                      extra={"TENON_TEST_RENDERER": renderer,
                             "TENON_TEST_FX": "1" if renderer == "software" else "2"}, timeout=360))
            if renderer == "software":
                compare(root, "soft.png", "beacon-wasm-rt.png", .01)
            else:
                compare(root, "live.png", "beacon-webgpu.png", 1.0)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-beacon-") as tmp:
        main(Path(tmp))
