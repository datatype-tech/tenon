"""Verify anisotropy, optical clipping, eye intersections, capacity and reset."""
import os
from pathlib import Path
from PIL import Image
import shutil
import subprocess
import sys
import tempfile


def run(*args):
    p = subprocess.run(args, capture_output=True, text=True, cwd=root, env=env, timeout=180)
    assert p.returncode == 0, (p.args, p.returncode, p.stdout, p.stderr)
    return p.stdout


def play(cmd, name, *mode, frames=(1, 2, 3, 4, 5)):
    for tick in frames:
        path = f"{name}-{tick}.png"
        log = run(*cmd, "--width", "192", "--height", "120", "--ticks", str(tick),
                  "--stride", "1", "--no-audio", "--capture", path, *mode)
        assert f"Puffs | {tick} frames" in log, log
        with Image.open(root/path) as picture:
            assert picture.size == (192, 120)
            im = picture.convert("RGB")
            left, right, wall, streak, empty = [im.getpixel(p) for p in
                                               [(54,60),(138,60),(96,60),(114,94),(96,87)]]
            if tick <= 2:
                assert left[1]>175 and right[0]>210, (name,left,right)
                assert min(streak[:2])>180 and max(wall+empty)<16, (name,streak,wall,empty)
            if tick == 3:
                assert min(left[2],right[2],wall[2])>180
            if tick == 4:
                assert left[2]>215 and max(right+wall)<16
            if tick == 5:
                assert im.getbbox() is None


env = dict(os.environ, SDL_VIDEODRIVER="x11", SDL_AUDIODRIVER="dummy",
           LIBGL_ALWAYS_SOFTWARE="1", WINEDEBUG="-all")
gpu = env.get("TENON_TEST_RENDERER") == "gpu"
with tempfile.TemporaryDirectory(prefix="tenon-particles-") as tmp:
    root = Path(tmp)
    project = root / "Puffs"
    cli = Path(sys.argv[1]).resolve()
    run(cli, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"),project/"game.bid")
    run(cli, "build", project, "--target", "linux-live", "--release")
    linux = project/"build/linux-live/game"
    play([linux], "sw", "--headless")
    play([linux], "sw-photo", "--headless", "--photo", "2")
    if gpu and shutil.which("xvfb-run"):
        play(["xvfb-run", "-a", linux], "gpu-photo", "--renderer", "gpu", "--photo", "2")
        for fx in ("0","1","2"):
            play(["xvfb-run","-a",linux], "gl"+fx, "--renderer", "gpu", "--fx", fx)
    run(cli, "build", project, "--target", "windows", "--release")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        env.setdefault("WINEPREFIX", str(root/"wine"))
        cmd = ["xvfb-run","-a",wine,project/"build/windows/game.exe"]
        play(cmd,"win","--headless",frames=(2,4))
        play(cmd, "win-photo", "--headless", "--photo", "2", frames=(1, 3))
        if gpu:
            play(cmd,"wingl","--renderer","gpu","--fx","2",frames=(1,3))
    run(cli, "build", project, "--target", "web", "--release")
    if shutil.which("node") and shutil.which("google-chrome"):
        for fx in ("0", "2") if gpu else ("0",):
            env["TENON_TEST_FX"] = fx
            run("node",Path(__file__).with_name("browser.mjs").resolve(),project/"build/web","particles")
