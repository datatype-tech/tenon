"""Change a submerged surface and use one game render as the next game's HUD."""
import os
from pathlib import Path
from PIL import Image, ImageStat
import shutil
import subprocess
import sys
import tempfile


def run(*args):
    p = subprocess.run(args, capture_output=True, text=True, cwd=root, env=env, timeout=180)
    assert p.returncode == 0, (p.args, p.returncode, p.stdout, p.stderr)
    return p.stdout


def shoot(cmd, fx, demo, threads, *mode):
    env["TENON_SOFTWARE_THREADS"] = str(threads)
    path = f"pool-{threads}-{demo}-{fx}.png"
    log = run(*cmd, *mode, "--width", "384", "--height", "216", "--no-audio",
              "--ticks", "12", "--stride", "1", "--fx", str(fx), "--capture", path,
              *(["--demo"] if demo else []))
    assert "Pool | 12 ticks" in log
    with Image.open(root / path) as im:
        return im.convert("RGB")


def verify(picture):
    # The smaller red image was loaded from the embedded badge. The real
    # scene has a blue bed. The badge ends at x=88 and at y=53.
    a = ImageStat.Stat(picture.crop((16, 37, 77, 51))).mean
    b = ImageStat.Stat(picture.crop((102, 129, 334, 193))).mean
    assert a[0]-a[2]>65 and b[2]-b[0]>50, (a,b)


env = dict(os.environ, SDL_VIDEODRIVER="x11", SDL_AUDIODRIVER="dummy",
           LIBGL_ALWAYS_SOFTWARE="1", WINEDEBUG="-all")
with tempfile.TemporaryDirectory(prefix="tenon-liquid-") as tmp:
    root = Path(tmp)
    cli = Path(sys.argv[1]).resolve()
    project = root / "Inlet"
    run(cli, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"), project/"game.bid")
    run(cli, "build", project, "--target", "linux-live", "--release")
    linux = project/"build/linux-live/game"
    def play(fx, demo, threads):
        return shoot([linux], fx, demo, threads, "--headless")
    assert play(1, False, 1).tobytes() == play(1, True, 2).tobytes()
    red = play(2, False, 1)
    for threads in (2, 4, 8):
        assert red.tobytes() == play(2, False, threads).tobytes()
    blue = play(2, True, 4)
    assert red.tobytes() != blue.tobytes()
    (project/"assets").mkdir(exist_ok=True)
    shutil.copyfile(root/"pool-1-False-2.png", project/"assets/badge.png")
    run(cli, "build", project, "--target", "linux-live", "--release")
    stamped = play(2, True, 4)
    verify(stamped)
    box = (0, 53, 384, 216)
    assert blue.crop(box).tobytes() == stamped.crop(box).tobytes()
    if env.get("TENON_TEST_RENDERER") == "gpu" and shutil.which("xvfb-run"):
        verify(shoot(["xvfb-run", "-a", linux], 2, True, 2, "--renderer", "gpu"))
    run(cli, "build", project, "--target", "windows", "--release")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        env.setdefault("WINEPREFIX", str(root/"wine"))
        cmd = ["xvfb-run", "-a", wine, project/"build/windows/game.exe"]
        solo = shoot(cmd, 2, True, 1, "--headless")
        verify(solo)
        assert solo.tobytes() == shoot(cmd, 2, True, 4, "--headless").tobytes()
    run(cli, "build", project, "--target", "web", "--release")
    if shutil.which("node") and shutil.which("google-chrome"):
        env["TENON_TEST_FX"] = "2"
        run("node",Path(__file__).with_name("browser.mjs").resolve(),project/"build/web","surface")
