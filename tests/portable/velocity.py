"""Deforming surfaces, disocclusion, rejection, and deterministic rest."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageStat

app = Path(sys.argv[1]).resolve()
source = Path(__file__).resolve()
modes = ["software", "gpu"] if os.getenv("TENON_TEST_RENDERER") == "gpu" else ["software"]


def run(*args, renderer=None):
    env = dict(os.environ)
    if renderer:
        env["TENON_TEST_RENDERER"] = renderer
    process = subprocess.run(args, cwd=tmp, env=env, capture_output=True, text=True, timeout=260)
    log = process.stdout + process.stderr
    assert not process.returncode and "VUID-" not in log, (args, log)
    return log


def frame(tick, rays=480, stride=1, aa="taa", record=False):
    args = ["--trace", mode + ".json"] if record else []
    run(game, "--renderer", mode, "--headless", "--no-audio", "--demo",
        "--width", "480", "--height", "270", "--rays", str(rays), "--fx", "1",
        "--ticks", str(tick), "--stride", str(stride), "--aa", aa,
        "--capture", "shot.png", *args)
    return Image.open(tmp / "shot.png").convert("RGB")


def error(image, target):
    return sum(ImageStat.Stat(ImageChops.difference(image, target)).rms)/3


with tempfile.TemporaryDirectory(prefix="tenon-motion-") as work:
    tmp = Path(work)
    project = tmp / "Shuttle"
    run(app, "init", project)
    shutil.copy(source.with_suffix(".bid"), project / "game.bid")
    run(app, "build", project, "--target", "linux-live", "--release")
    game = project / "build/linux-live/game"
    browser = shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome"))
    if browser:
        (project / "tenon.workers").write_text("3\n")
        run(app, "build", project, "--target", "web", "--release")
    reference = {}
    for mode in modes:
        frame(26, 240, record=True)
        events = json.loads((tmp / (mode + ".json")).read_text())["traceEvents"]
        rows = [e["args"] for e in events if e["name"] == "trace"]
        states = ["none"] + ["surface"]*9 + ["none"]*9 + ["mixed"]*5 + ["none"]*2
        assert [r["motion"] for r in rows] == states
        assert [r["tracking"] for r in rows] == [s != "none" for s in states]
        assert [r["pass"] for r in rows[10:19]] == [1, 2, 3, 4, 4, 1, 2, 1, 2]
        # Stopping, teleporting, hiding part of the object and stopping a pan
        # must each produce a first sample identical to a cold draw.
        for tick in (11, 16, 18, 25):
            assert frame(tick, 240) == frame(tick, 240, tick), (mode, tick)
        target = frame(10, stride=10, aa="ssaa4")
        for rays in (480, 240):
            live = frame(10, rays)
            warm, cold = error(live, target), error(frame(10, rays, 10), target)
            print(mode, rays, "RMS vs SSAA", warm, cold, flush=True)
            assert warm < cold * (.88 if rays == 480 else .987)
        for tick in (10, 24):
            for rays in (480, 241):
                live = frame(tick, rays)
                if mode == "software":
                    reference[tick, rays] = live
                else:
                    assert error(live, reference[tick, rays]) < .5, (tick, rays)
        if browser:
            print(run("node", source.with_name("browser.mjs"), project / "build/web",
                      "velocity", renderer=mode))
