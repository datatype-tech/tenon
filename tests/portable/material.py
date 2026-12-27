"""Verify texCoord override and mask visibility in both portable renderers."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"cli"))
from cutout import glb, layers
from PIL import Image


def run(*args):
    subprocess.run(args, check=True, env=env, timeout=120)


def check(path):
    with Image.open(path) as source:
        image = source.convert("RGB")
        # Red emission on white base, green on green. Rear magenta panel
        # must be visible in both cutouts, including the 180/255 alpha one.
        a,b,c,d = (image.getpixel((x,y)) for y in (106,150) for x in (138,182))
        print(path.name, a,b,c,d)
        assert a[0]>a[1]+15 and a[1]>40 and a[2]>40, a
        assert b[1]>105 and b[0]<10 and b[2]<10, b
        for value in (c,d):
            assert value[0]>60 and value[1]<10 and value[2]>60, value


def create(folder, player):
    project = folder/"Layers"
    run(player, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"), project/"game.bid")
    (project/"assets").mkdir()
    (project/"assets/layers.glb").write_bytes(glb(*layers()))
    return project


env = dict(os.environ, SDL_VIDEODRIVER="x11", LIBGL_ALWAYS_SOFTWARE="1", SDL_AUDIODRIVER="dummy")
if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-layers-") as d:
        root = Path(d)
        project = create(root, sys.argv[1])
        run(sys.argv[1], "build", project, "--target", "linux-live", "--release")
        args = [project/"build/linux-live/game", "--ticks", "1", "--no-audio",
                "--width", "256", "--height", "256"]
        run(*args, "--headless", "--capture", root/"software.png")
        check(root/"software.png")
        if env.get("TENON_TEST_RENDERER")=="gpu" and shutil.which("xvfb-run"):
            for fx in ("0", "2"):
                path = root/f"gl{fx}.png"
                run("xvfb-run","-a",*args,"--renderer","gpu","--fx",fx,"--capture",path)
                check(path)
