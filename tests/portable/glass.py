"""Check Snell displacement, neutral glass, total internal reflection and coloured shadows."""
from math import asin, radians, sin, cos
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from PIL import Image


cli = Path(sys.argv[1]).resolve()
here = Path(__file__).resolve().parent
gpu = os.environ.get("TENON_TEST_RENDERER") == "gpu"


def run(*args):
    result = subprocess.run(args, cwd=base, env=env, capture_output=True, text=True, timeout=210)
    log = result.stdout + result.stderr
    assert result.returncode == 0 and "VUID-" not in log and "Validation Error" not in log, (args, log)
    return log


def chart(pic, photo):
    angle = radians(45)
    inside = asin(sin(angle)/1.5)
    expected = 40 * .8 * sin(angle - inside) / cos(inside)
    for mid in range(88, 260, 36):
        for y, target in ((50, expected), (124, 0)):
            stripe = [x+.5 for x in range(mid-15, mid+16) if pic.getpixel((x,y))[2] > 140]
            assert 7 <= len(stripe) <= 10, (mid, stripe)
            measured = sum(stripe)/len(stripe) - mid
            assert abs(measured-target) < .7, (mid, y, measured, target)
        r, g, b = pic.getpixel((mid+10, 50))
        assert r > 90 and r+20 < g < b and b > 210, (r,g,b)
        assert min(pic.getpixel((mid, 124))) > 210
    thin, thick = (pic.getpixel((x,90)) for x in (124,196))
    if photo:
        # Filmic compresses highlights according to the luminance of all
        # three channels. Expect different post-curve red and green values.
        for actual, target in ((thin, (204,222,253)), (thick, (181,198,252))):
            assert max(abs(x-y) for x,y in zip(actual,target)) <= 2, (actual,target)
    else:
        assert thin[0] > thick[0]+32 and thin[1] > thick[1]+15, (thin,thick)
        assert abs(thin[0]-thick[1]) <= 1 and thin[2] == thick[2], (thin,thick)
    print("Five parallel bars verified; target displacement", expected, "photo" if photo else "live")


def verify(name, cmd, renderer):
    for mode in ("chart", "demo", "intro", "photo"):
        target = base / (name + "-" + mode + ".png")
        extra = ["--photo","4"] if mode == "photo" else [] if mode == "chart" else ["--"+mode]
        log = run(*cmd, "--headless", "--width", "320", "--height", "180", "--ticks", "2", "--stride", "1",
                  "--rays", "320", "--renderer", renderer, "--fx", "1", "--no-audio", *extra, "--capture", target)
        assert "Glass | drawn" in log
        with Image.open(target) as im:
            pic = im.convert("RGB")
        r,g,b = pic.getpixel((160,90))
        control = pic.getpixel((115,90))
        if mode == "intro":
            assert b > g+25 and g > r+35 and control[0] > 160, (r,g,b,control)
        elif mode == "demo":
            assert g > 200 and max(r,b) < 3 and control[0] > 200, (r,g,b,control)
        else:
            chart(pic, mode == "photo")


with tempfile.TemporaryDirectory(prefix="tenon-glass-") as temp:
    base = Path(temp)
    env = dict(os.environ, WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(base / "wine"))
    game = base / "Optics"
    run(cli, "init", game)
    shutil.copyfile(here / "glass.bid", game / "game.bid")
    for platform in ("linux-live","web","windows"):
        run(cli, "build", game, "--target", platform, "--release")
    folder = game / "build"
    player = [folder / "linux-live/game"]
    verify("linux", player, "software")
    if gpu:
        verify("vulkan", player, "gpu")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        verify("wine", ["xvfb-run", "-a", wine, folder / "windows/game.exe"], "software")
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        for renderer in (["software", "gpu"] if gpu else ["software"]):
            env["TENON_TEST_RENDERER"] = renderer
            print(run("node", here / "browser.mjs", folder / "web", "glass"))
