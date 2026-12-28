"""Measure missing HDR fill using an occluder behind the camera."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from PIL import Image, ImageChops, ImageStat

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "cli"))
from dome import fixture


def run(*args, env=None):
    p = subprocess.run(args, env=env, text=True, capture_output=True, timeout=180)
    assert p.returncode == 0 and "VUID-" not in p.stderr, (args, p.stdout, p.stderr)


def project(cli, folder):
    run(cli, "init", folder)
    shutil.copy(here / "contact.bid", folder / "game.bid")
    (folder / "assets").mkdir()
    fixture(folder / "assets/dome.hdr", lambda x, y: (128, 128, 128, 129))


def capture(game, backend, outfile, aa, *flags):
    run(game, "--headless", "--renderer", backend, "--width", "320", "--height", "180",
        "--rays", "native", "--ticks", "8" if aa == "taa" else "1", "--stride", "1",
        "--fx", "2", "--aa", aa, "--no-audio", "--capture", outfile, *flags)
    with Image.open(outfile) as image:
        return image.convert("RGB")


def measure(image):
    def band(x):
        return ImageStat.Stat(image.crop((x, 30, x+16, 150)))
    left, middle, right = map(band, [40, 152, 264])
    a, b, c = (s.mean[0] for s in (left, middle, right))
    print("Wall", a, b, c, "noise", left.stddev[0], flush=True)
    assert a + 5 < b < c - 5 and left.stddev[0] < 5


def check(cli, root):
    path = root / "Contact"
    project(cli, path)
    run(cli, "build", path, "--target", "linux-live", "--release")
    samples = {}
    modes = ["software", "gpu"] if os.environ.get("TENON_TEST_RENDERER") == "gpu" else ["software"]
    for backend in modes:
        def shot(aa, *flags):
            return capture(path / "build/linux-live/game", backend, root / "wall.png", aa, *flags)
        for aa in ["ssaa4", "taa"]:
            image = shot(aa)
            measure(image)
            ref = samples.setdefault(aa, image)
            assert max(ImageStat.Stat(ImageChops.difference(image, ref)).mean) < 1
        # Identity checks. The unseen panel is too far, glass, or emissive.
        baseline = shot("ssaa4", "--demo")
        for flags in [("--intro",), ("--intro", "--demo")]:
            assert ImageChops.difference(baseline, shot("ssaa4", *flags)).getbbox() is None
        for image in [baseline, shot("off"), shot("ssaa4", "--fx", "1")]:
            assert all(hi - lo < 3 and lo > 100 for lo, hi in image.getextrema())

    if shutil.which("node") and shutil.which(os.environ.get("CHROME", "google-chrome")):
        run(cli, "build", path, "--target", "web", "--release")
        for backend in modes:
            env = dict(os.environ, TENON_TEST_RENDERER=backend, TENON_TEST_FX="2")
            run("node", here / "browser.mjs", path / "build/web", "contact", root, env=env)
            name = "webgpu" if backend == "gpu" else "wasm-rt"
            with Image.open(root / (name+".png")) as image:
                wall = image.convert("RGB")
                measure(wall)
                assert max(ImageStat.Stat(ImageChops.difference(wall, samples["taa"])).mean) < 1


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-contact-") as directory:
        check(Path(sys.argv[1]).resolve(), Path(directory))
