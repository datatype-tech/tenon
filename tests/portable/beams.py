"""The depth-tested beam lights both sides of the post, never its silhouette."""
import os
from pathlib import Path
from PIL import Image, ImageStat
import shutil
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
cli = Path(sys.argv[1]).resolve()
env = dict(os.environ, WINEDEBUG="-all", SDL_VIDEODRIVER="x11",
           SDL_AUDIODRIVER="dummy", LIBGL_ALWAYS_SOFTWARE="1")
gpu = env.get("TENON_TEST_RENDERER") == "gpu"


def run(*args):
    p = subprocess.run(args, cwd=root, env=env, capture_output=True, text=True, timeout=200)
    assert p.returncode == 0, (args, p.stdout, p.stderr)
    return p.stdout


def compare(name, *command, full=False):
    def shoot(frame, *options):
        dest = root / f"{name}-{frame}.png"
        args = (["--frames", "2", "--quality", "live", "--backend", "cpu", "-o"] if full
                else ["--fx", "2", "--stride", "1", "--ticks", "2", "--no-audio", "--capture"])
        log = run(*command, "--width", "320", "--height", "180", *options, *args, dest)
        assert "Shaft | drawn" in log
        with Image.open(dest) as im:
            signal = [ImageStat.Stat(im.crop((x-4, 87, x+4, 93))).mean[0] for x in (105, 160, 212)]
        print(name, frame, signal, flush=True)
        return signal

    plain = shoot(0)
    lit = shoot(1, "--demo")
    assert min(lit[i]-plain[i] for i in (0, 2)) > 12
    assert abs(lit[1]-plain[1]) < 1
    # Two opaque blockers at different depths. Both must be clear when
    # the authored fog starts behind the far wall, even with no lamp beams.
    near = shoot(3, "--no-hud")
    far = shoot(4, "--no-hud", "--intro")
    assert near[1] > far[1] + 25 and near[0] > near[1] + 12 and max(far) < 12, (near, far)
    if full:
        shutter = shoot(2, "--intro", "--demo")
        assert abs(shutter[2]-plain[2]) < 1


with tempfile.TemporaryDirectory(prefix="tenon-beam-") as tmp:
    root = Path(tmp)
    project = root / "Shaft"
    run(cli, "init", project)
    shutil.copyfile(here / "beams.bid", project / "game.bid")
    run(cli, "build", project, "--target", "linux")
    compare("native", project / "build/game", "--headless", full=True)
    run(cli, "build", project, "--target", "linux-live", "--release")
    game = project / "build/linux-live/game"
    compare("software", game, "--headless")
    if gpu and shutil.which("xvfb-run"):
        compare("gl", "xvfb-run", "-a", game, "--renderer", "gpu")
    run(cli, "build", project, "--target", "windows", "--release")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if shutil.which("xvfb-run") and Path(wine).is_file():
        env.setdefault("WINEPREFIX", str(root / "wine"))
        cmd = ["xvfb-run", "-a", wine, project / "build/windows/game.exe"]
        compare("windows", *cmd, "--headless")
        if gpu:
            compare("windows-gl", *cmd, "--renderer", "gpu")
    run(cli, "build", project, "--target", "web", "--release")
    if shutil.which("node") and shutil.which("google-chrome"):
        for renderer in (["gpu", "software"] if gpu else ["software"]):
            env.update(TENON_TEST_RENDERER=renderer, TENON_TEST_FX="2")
            print(run("node", here / "browser.mjs", project / "build/web", "beams"))
