"""Check the coverage, convergence and rejection of stale primary samples."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

app = Path(sys.argv[1]).resolve()
source = Path(__file__).resolve()
modes = ["software", "gpu"] if os.getenv("TENON_TEST_RENDERER") == "gpu" else ["software"]


def run(*args, mode=None):
    env = dict(os.environ)
    if mode:
        env["TENON_TEST_RENDERER"] = mode
    process = subprocess.run(args, check=False, cwd=tmp, env=env, capture_output=True,
                             text=True, timeout=250)
    log = process.stdout + process.stderr
    assert process.returncode == 0 and "VUID-" not in log, (args, process.returncode, log)
    return log


def frame(w, h, rays, ticks, aa, demo=False, stride=1):
    args = ["--demo"] if demo else []
    run(game, "--renderer", mode, "--headless", "--no-audio", "--width", str(w),
        "--height", str(h), "--rays", str(rays), "--ticks", str(ticks),
        "--stride", str(stride), "--aa", aa, "--capture", "output.png", *args)
    return (tmp / "output.png").read_bytes()


with tempfile.TemporaryDirectory(prefix="tenon-refine-") as work:
    tmp = Path(work)
    project = tmp / "Settle"
    run(app, "init", project)
    shutil.copy(source.with_suffix(".bid"), project / "game.bid")
    run(app, "build", project, "--target", "linux-live", "--release")
    game = project / "build/linux-live/game"
    run(app, "build", project, "--target", "web", "--release")
    for mode in modes:
        for w, h, n, passes, count, aa in [
            (320, 180, 160, 4, 1, "off"),
            (321, 179, 120, 9, 1, "fxaa"),
            (320, 180, 160, 4, 3, "taa"),
            (384, 216, 96, 16, 1, "ssaa2"),
            (192, 108, 96, 4, 1, "ssaa4"),
        ]:
            expected = frame(w, h, w, count, aa)
            assert frame(w, h, n, count * passes, aa) == expected, (mode, w, h, n, aa)
        for step in [5, 6, 7]:
            # One frame at the destination, after changing a material, a light,
            # then the camera. No previous colour should survive that edit.
            previous = frame(320, 180, 160, step, "taa", True)
            cut = frame(320, 180, 160, step, "taa", True, step)
            assert previous == cut, (step, mode)
        if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
            print(run("node", source.with_name("browser.mjs"), project / "build/web",
                      "refine", mode=mode))
