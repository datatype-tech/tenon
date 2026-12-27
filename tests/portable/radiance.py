"""Render an off-camera color bounce, with a no-bounce control."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile

if os.environ.get("TENON_TEST_RENDERER") != "gpu" or not shutil.which("xvfb-run"):
    sys.exit(77)
from PIL import Image, ImageChops, ImageStat

player = Path(sys.argv[1])
env = dict(os.environ, SDL_VIDEODRIVER="x11", LIBGL_ALWAYS_SOFTWARE="1", SDL_AUDIODRIVER="dummy")


def run(*args):
    subprocess.run(args, check=True, env=env, timeout=120)


def shoot(fx, demo):
    name = root / f"fx{fx}-{'blue' if demo else 'red'}.png"
    run("xvfb-run", "-a", project / "build/linux-live/game", "--renderer", "gpu",
        "--fx", str(fx), "--width", "384", "--height", "216", "--no-audio",
        "--ticks", "1", "--capture", name, *(["--demo"] if demo else []))
    with Image.open(name) as im:
        return im.convert("RGB")


with tempfile.TemporaryDirectory(prefix="tenon-light-") as tmp:
    root = Path(tmp)
    project = root / "Bounce"
    run(player, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"), project / "game.bid")
    run(player, "build", project, "--target", "linux-live", "--release")
    control = shoot(1, False)
    assert not ImageChops.difference(control, shoot(1, True)).getbbox()
    red = shoot(2, False)
    blue = shoot(2, True)
    # No repeating stripes on a uniformly lit plane.
    for frame in (control, red, blue):
        far = frame.crop((300, 8, 380, 208))
        assert max(ImageStat.Stat(far).stddev) < 1.25, ImageStat.Stat(far).stddev
    diff = ImageChops.difference(red, blue)
    assert not diff.crop((300, 8, 380, 208)).getbbox()
    def near(image):
        return ImageStat.Stat(image.crop((8, 10, 76, 206))).mean
    a, b = near(red), near(blue)
    assert a[0]-b[0] > 5 and b[2]-a[2] > 5 and abs(a[1]-b[1]) < 2, (a,b)
