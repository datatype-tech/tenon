"""Two depth charts should exchange sharpness when only focus changes."""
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
    p = subprocess.run(args, cwd=root, env=env, capture_output=True, text=True, timeout=180)
    assert p.returncode == 0, (args, p.stdout, p.stderr)
    return p.stdout


def compare(name, *args):
    def shoot(fx, far):
        dest = root / f"{name}-{fx}-{far}.png"
        output = run(*args, "--capture", dest, "--width", "320", "--height", "180",
                     "--fx", str(fx), "--no-audio", "--stride", "1", "--ticks", "2",
                     *(["--demo"] if far else []))
        assert "DOF | drawn" in output
        with Image.open(dest) as im:
            result = [ImageStat.Stat(im.crop((x, 60, x + 90, 120))).stddev[1] for x in (38, 192)]
        print(name, fx, far, result, flush=True)
        return dest.read_bytes(), result

    plain, values = shoot(1, False)
    assert min(values) > 75 and plain == shoot(1, True)[0]
    frames = []
    for far in (False, True):
        image, values = shoot(2, far)
        assert values[far] > 75 and values[not far] < 45
        frames.append(image)
    for fx in (1, 2):
        target = root / f"{name}-{fx}-grade.png"
        run(*args, "--capture", target, "--width", "320", "--height", "180", "--fx", str(fx),
            "--no-audio", "--ticks", "2", "--stride", "1", "--intro")
        with Image.open(target) as im:
            red, green, blue = ImageStat.Stat(im.crop((38, 60, 128, 120))).mean[:3]
            assert red > 35
            assert red-blue > 35 if fx == 1 else abs(red-blue) < 1.5
        print(name, "grade", fx, (red, green, blue), flush=True)
    return frames


with tempfile.TemporaryDirectory(prefix="tenon-lens-") as tmp:
    root = Path(tmp)
    project = root / "Lens"
    run(cli, "init", project)
    shutil.copyfile(here / "defocus.bid", project / "game.bid")
    run(cli, "build", project, "--target", "linux-live", "--release")
    game = project / "build/linux-live/game"
    env["TENON_SOFTWARE_THREADS"] = "1"
    serial = compare("serial", game, "--headless")
    env["TENON_SOFTWARE_THREADS"] = "4"
    assert compare("parallel", game, "--headless") == serial
    if gpu and shutil.which("xvfb-run"):
        compare("gl", "xvfb-run", "-a", game, "--renderer", "gpu")
    run(cli, "build", project, "--target", "windows", "--release")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if shutil.which("xvfb-run") and Path(wine).is_file():
        env.setdefault("WINEPREFIX", str(root / "wine"))
        cmd = ["xvfb-run", "-a", wine, project / "build/windows/game.exe"]
        compare("win", *cmd, "--headless")
        if gpu:
            compare("win-gl", *cmd, "--renderer", "gpu")
    run(cli, "build", project, "--target", "web", "--release")
    if shutil.which("node") and shutil.which("google-chrome"):
        for renderer in (["gpu", "software"] if gpu else ["software"]):
            env["TENON_TEST_RENDERER"] = renderer
            run("node", here / "browser.mjs", project / "build/web", "defocus")
