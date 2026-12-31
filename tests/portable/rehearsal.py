"""Check the same layered animation state after shipping and relocating a project."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageStat


def run(folder, *cmd):
    env = dict(os.environ, WINEDEBUG="-all", SDL_AUDIODRIVER="dummy")
    env.setdefault("WINEPREFIX", str(folder / "wine"))
    env.pop("LD_LIBRARY_PATH", None)
    timeout = 380 if "package" in cmd else 140
    done = subprocess.run(cmd, cwd=folder, env=env, text=True, capture_output=True, timeout=timeout)
    log = done.stdout + done.stderr
    print(log, flush=True)
    assert done.returncode == 0, cmd
    return log


def check(root, release):
    expected = "Rehearsal | 120 ticks | Run"
    base = ["--headless", "--demo", "--no-audio", "--width", "640", "--height", "360"]
    log = run(root, release / "linux/bin/game", *base, "--backend", "cpu", "--quality", "live",
              "--frames", "2", "--fps", "1", "--record", "full.tnr", "-o", "full.png")
    assert expected in log

    def play(tag, *cmd):
        text = run(root, *cmd, *base, "--ticks", "120", "--stride", "120", "--rays", "native",
                   "--aa", "off", "--fx", "2", "--renderer", "software", "--capture", tag + ".png",
                   "--record", tag + ".tnr", "--watch", "animation:tick==120")
        assert expected in text
        assert (root / (tag + ".tnr")).read_bytes() == (root / "full.tnr").read_bytes()
        marks = [json.loads(line.split("TENON_SCRIPT ", 1)[1])
                 for line in text.splitlines() if "TENON_SCRIPT " in line]
        assert len(marks) == 1 and marks[0]["tick"] == 120 and marks[0]["point"] == "animation"
        values = marks[0]["values"]
        assert values["state"] == "Run" and values["raise"] == 1 and values["weight"] == 1
        assert values["matching"] and values["chosen"] == "Run" and values["queries"] == 20
        assert 0 <= values["sample"] < 111 and 0 < values["tested"] <= 111
        with Image.open(root / (tag + ".png")) as image:
            assert image.size == (640, 360) and min(ImageStat.Stat(image.convert("RGB")).stddev) > 10
            return image.convert("RGB")

    def fall(tag, *cmd):
        text = run(root, *cmd, *base, "--ticks", "260", "--stride", "65", "--rays", "native",
                   "--aa", "off", "--fx", "2", "--renderer", "software", "--capture", tag + ".png",
                   "--watch", "animation:tick==260")
        shot = next(json.loads(line.split("TENON_SCRIPT ", 1)[1])
                    for line in text.splitlines() if "TENON_SCRIPT " in line)
        assert shot["tick"] == 260 and shot["values"]["physics"] == 1
        with Image.open(root / (tag + ".png")) as image:
            return image.convert("RGB")

    linux = play("linux", release / "linux/bin/game-live")
    down = fall("linux-fall", release / "linux/bin/game-live")
    assert max(ImageStat.Stat(ImageChops.difference(down, linux)).mean) > 1
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        windows = play("windows", "xvfb-run", "-a", wine, release / "windows/game.exe")
        fallen = fall("windows-fall", "xvfb-run", "-a", wine, release / "windows/game.exe")
        for a, b in ((linux, windows), (down, fallen)):
            means = ImageStat.Stat(ImageChops.difference(a, b)).mean
            assert max(means) < 1, means
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        run(root, "node", Path(__file__).resolve().with_suffix(".mjs"), release / "web")


if __name__ == "__main__":
    app = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory(prefix="tenon-rehearsal-") as temp:
        folder = Path(temp)
        project = folder / "排练场 Studio"
        run(folder, app, "init", project, "--template", "motion")
        (project / "tenon.workers").write_text("4\n")
        run(folder, app, "package", project, "--target", "all", "-o", folder / "Release")
        shutil.rmtree(project)
        check(folder, (folder / "Release").rename(folder / "Moved"))
