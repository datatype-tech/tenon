"""Layer order must survive packaging and rendering on three platforms."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from PIL import Image

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "cli"))
from transparency import stack, glb


def run(*args):
    result = subprocess.run(args, cwd=root, env=env, capture_output=True, text=True, timeout=180)
    assert result.returncode == 0, (result.args, result.stdout, result.stderr)
    print(result.stdout)


def verify(name, *args, effects=2):
    path = root / (name + ".png")
    run(*args, "--ticks", "2", "--stride", "1", "--width", "256", "--height", "256",
        "--fx", str(effects), "--no-audio", "--capture", path)
    with Image.open(path) as im:
        image = im.convert("RGB")
    # All three quads share a diagonal. Drawing that edge twice would
    # change the weights of the first two layers at the center.
    print(name, image.getpixel((160, 128)))
    for x in range(146, 165):
        for y in range(119, 138):
            r, g, b = image.getpixel((x, y))
            assert r > 25 and g > r + 10 and b > r + 10 and abs(g - b) < 9, (x, y, r, g, b)
    return image.tobytes()


env = dict(os.environ, SDL_VIDEODRIVER="x11", LIBGL_ALWAYS_SOFTWARE="1",
           SDL_AUDIODRIVER="dummy", WINEDEBUG="-all")
gpu = env.get("TENON_TEST_RENDERER") == "gpu"
with tempfile.TemporaryDirectory(prefix="tenon-alpha-") as tmp:
    root = Path(tmp)
    project = root / "Panes"
    cli = Path(sys.argv[1]).resolve()
    run(cli, "init", project)
    shutil.copyfile(here / "material.bid", project / "game.bid")
    (project / "assets").mkdir()
    (project / "assets/layers.glb").write_bytes(glb(*stack()))
    run(cli, "build", project, "--target", "linux-live", "--release")
    game = project / "build/linux-live/game"
    env["TENON_SOFTWARE_THREADS"] = "1"
    single = verify("serial", game, "--headless")
    env["TENON_SOFTWARE_THREADS"] = "4"
    assert single == verify("parallel", game, "--headless")
    if gpu and shutil.which("xvfb-run"):
        for fx in (0, 2):
            verify(f"gl-{fx}", "xvfb-run", "-a", game, "--renderer", "gpu", effects=fx)
    run(cli, "build", project, "--target", "windows", "--release")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        env.setdefault("WINEPREFIX", str(root / "wine"))
        player = ["xvfb-run", "-a", wine, project / "build/windows/game.exe"]
        verify("win", *player, "--headless")
        if gpu:
            verify("win-gl", *player, "--renderer", "gpu")
    run(cli, "build", project, "--target", "web", "--release")
    if shutil.which("node") and shutil.which("google-chrome"):
        for renderer in (["gpu", "software"] if gpu else ["software"]):
            env["TENON_TEST_RENDERER"] = renderer
            run("node", here / "browser.mjs", project / "build/web", "layers")
