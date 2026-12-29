"""Exercise light extent without confusing a shadow edge with a silhouette."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageStat

here = Path(__file__).resolve().parent
cli = Path(sys.argv[1]).resolve()
modes = ["software", "gpu"] if os.getenv("TENON_TEST_RENDERER") == "gpu" else ["software"]


def run(*args, mode="software"):
    env = dict(os.environ, TENON_TEST_RENDERER=mode)
    p = subprocess.run(args, cwd=tmp, env=env, text=True, capture_output=True, timeout=240)
    assert p.returncode == 0 and "VUID-" not in p.stderr, (args, p.stdout, p.stderr)
    return p.stdout


def capture(light, aa, mode, ticks, rays=320, fx=2):
    path = tmp / "wall.png"
    flags = {"sun": [], "wide": ["--demo", "--no-hud"], "panel": ["--demo"], "point": ["--intro"],
             "spot": ["--intro", "--demo"]}[light]
    text = run(game, "--headless", "--renderer", mode, "--fx", str(fx), "--aa", aa,
               "--ticks", str(ticks), "--stride", "1", "--no-audio", "--width", "320",
               "--height", "180", "--rays", str(rays), "--capture", path, *flags)
    assert "Emitter | ready" in text
    with Image.open(path) as im:
        return im.convert("RGB")


def stipple(image):
    # Every column of the upright shadow has fixed visibility. Estimate
    # noise from the variation across rows, away from the receiver edges.
    noise = [ImageStat.Stat(image.crop((x, 32, x+1, 148))).stddev[0]
             for x in range(105, 146)]
    return sum(noise)/len(noise)


def measure(image, soft):
    # Integrate over columns on a flat wall. Hard shadows have an abrupt
    # step. The penumbra widens, but the center and fully lit wall remain.
    columns = [sum(image.getpixel((x, y))[0] for y in range(32, 148)) / 116
               for x in range(91, 263)]
    jump = max(abs(x-y) for x, y in zip(columns, columns[1:]))
    levels = len({round(v) for v in columns if 85 <= v < 133})
    assert max(columns) - min(columns) > 60, (min(columns), max(columns))
    if soft:
        assert jump < 10 and levels > 20, (jump, levels)
    else:
        assert jump > 40, jump
    return round(jump, 2)


with tempfile.TemporaryDirectory(prefix="tenon-emitter-") as work:
    tmp = Path(work)
    project = tmp / "Emitter"
    run(cli, "init", project)
    shutil.copy(here / "penumbra.bid", project / "game.bid")
    run(cli, "build", project, "--target", "linux-live", "--release")
    game = project / "build/linux-live/game"
    samples = {}
    for mode in modes:
        for light in ["sun", "panel", "point", "spot"]:
            for aa in ["off", "ssaa2", "ssaa4", "taa"]:
                image = capture(light, aa, mode, 8 if aa == "taa" else 1)
                print(mode, light, aa, measure(image, aa != "off"), flush=True)
                if light == "sun" and aa == "taa":
                    assert stipple(image) < 3.5
                    for steps, width, limit in [(1, 320, 6), (4, 96, 10), (8, 96, 10)]:
                        partial = capture("sun", aa, mode, steps, width)
                        measure(partial, True)
                        noise = stipple(partial)
                        print(mode, "sweep", steps, width, noise, flush=True)
                        assert noise < limit, noise
                if mode == "software":
                    samples[light, aa] = image
                else:
                    delta = ImageChops.difference(samples[light, aa], image)
                    assert max(ImageStat.Stat(delta).mean) < 0.4
        # The same power spread over 16 times the area must soften
        # visibility without multiplying the brightness of the lit wall.
        small = capture("panel", "off", mode, 1)
        wide = capture("wide", "off", mode, 1)
        x, y = small.getpixel((260, 90))[0], wide.getpixel((260, 90))[0]
        assert 100 < x < 230 and abs(x-y) < 4, (mode, x, y)
        broad = capture("wide", "taa", mode, 8)
        sharp = capture("panel", "taa", mode, 8)
        diff = ImageChops.difference(broad, sharp).crop((110, 20, 144, 160))
        assert max(ImageStat.Stat(diff).mean) > 8, (mode, ImageStat.Stat(diff).mean)
        # The medium quality preset retains center visibility. A sparse TAA
        # sweep must land at the same emitter coordinates as dense rays.
        measure(capture("sun", "ssaa4", mode, 1, fx=1), False)
        dense = capture("sun", "taa", mode, 4)
        assert dense.tobytes() == capture("sun", "taa", mode, 16, 160).tobytes()
        delta = ImageChops.difference(dense, capture("sun", "ssaa4", mode, 1))
        assert max(hi for _, hi in delta.getextrema()) <= 2

    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        run(cli, "build", project, "--target", "web", "--release")
        for mode in modes:
            print(run("node", here / "browser.mjs", project / "build/web",
                      "penumbra", mode=mode))
