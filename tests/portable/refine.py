"""Check the coverage, convergence and rejection of stale primary samples."""
import os
from pathlib import Path
from io import BytesIO
import shutil
import subprocess
import sys
import tempfile
import timing

from PIL import Image, ImageChops, ImageStat

app = Path(sys.argv[1]).resolve()
source = Path(__file__).resolve()
modes = ["software", "gpu"] if os.getenv("TENON_TEST_RENDERER") == "gpu" else ["software"]


def run(*args, mode=None):
    env = dict(os.environ)
    if mode:
        env["TENON_TEST_RENDERER"] = mode
    # Nine independent documents each compile a fresh shader set on software WebGPU.
    limit = 480 if mode == "gpu" else 250
    if mode == "gpu":
        env.setdefault("TENON_BROWSER_TIMES", "1")
    try:
        process = subprocess.run(args, check=False, cwd=tmp, env=env, capture_output=True,
                                 text=True, timeout=limit)
    except subprocess.TimeoutExpired as error:
        progress = (error.stdout or b"") + (error.stderr or b"")
        raise AssertionError(f"{args} exceeded {limit}s\n{progress[-3000:].decode(errors='replace')}") from error
    log = process.stdout + process.stderr
    assert process.returncode == 0 and "VUID-" not in log, (args, process.returncode, log)
    return log


def frame(w, h, rays, ticks, aa, demo=False, stride=1, fx=1):
    args = ["--fx", str(fx)] + (["--demo"] if demo else [])
    run(game, "--renderer", mode, "--headless", "--no-audio", "--width", str(w),
        "--height", str(h), "--rays", str(rays), "--ticks", str(ticks),
        "--stride", str(stride), "--aa", aa, "--capture", "output.png", *args)
    return (tmp / "output.png").read_bytes()


def difference(a, b):
    delta = ImageChops.difference(*[Image.open(BytesIO(png)).convert("RGB") for png in (a,b)])
    return sum(ImageStat.Stat(delta).mean) / 3


with tempfile.TemporaryDirectory(prefix="tenon-refine-") as work:
    tmp = Path(work)
    project = tmp / "Settle"
    run(app, "init", project)
    shutil.copy(source.with_suffix(".bid"), project / "game.bid")
    run(app, "build", project, "--target", "linux-live", "--release")
    game = project / "build/linux-live/game"
    run(app, "build", project, "--target", "web", "--release")
    if shutil.which("xvfb-run"):
        run("env", "TENON_PRIVATE_XVFB=1", "xvfb-run", "-a", "-s",
            "-screen 0 1280x720x24", sys.executable, "-B", source.with_name("window_size.py"), game)
    probes = {}
    reconstruction = {}
    for mode in modes:
        for view in ["beauty", "albedo", "normal", "depth", "roughness", "metallic", "ao",
                     "triangles", "objects", "materials", "uv0", "uv1", "emission", "opacity"]:
            path = tmp / f"{mode}-{view}.png"
            args = [game, "--renderer", mode, "--headless", "--no-audio", "--width", "320",
                    "--height", "180", "--ticks", "1", "--view", view, "--probe", "160,90",
                    "--capture", path]
            log = run(*args)
            assert "Tenon probe | 160,90 | triangles " in log and " | material " in log, log
            assert " | position " in log and " | normal " in log and " | metallic " in log, log
            assert " | object 3 | opacity 1 | uv0 -" in log and " | uv1 0 0 | emission 0 0 0" in log
            if view == "beauty":
                continue
            pixels = Image.open(path).convert("RGB")
            if mode == "software":
                probes[view] = pixels
                # Attributes ignore display operations. Do not save debug colors
                # into a real scene's temporal history.
                run(*args, "--aa", "fxaa", "--filter", "convex", "--filter-strength", "100")
                assert pixels.tobytes() == Image.open(path).convert("RGB").tobytes()
                assert pixels.getpixel((0, 0)) == (0, 0, 0)
            else:
                delta = ImageChops.difference(probes[view], pixels)
                assert max(ImageStat.Stat(delta).mean) < 0.3, view
        assert len({probes[k].tobytes() for k in ("albedo", "normal", "depth", "roughness",
                                               "metallic", "ao", "triangles")}) == 7
        # Two brass objects share a material. UV0 includes negative coordinates.
        for k, count in [("objects", 4), ("materials", 3), ("opacity", 2)]:
            assert len(probes[k].getcolors()) == count
        assert probes["objects"].getpixel((160, 90)) == (241, 233, 221)
        assert probes["uv0"].getpixel((160, 90)) == (220, 240, 0)
        assert not probes["uv1"].getbbox() and not probes["emission"].getbbox()
        for key,value in [("--probe","320,0"), ("--probe","3,"), ("--probe","0,-1"),
                          ("--view","unknown")]:
            invalid = subprocess.run([game,"--headless","--width","320",key,value],cwd=tmp,
                                     capture_output=True, timeout=15)
            assert invalid.returncode != 0, (key,value)

        # Same 4x4 ray lattice, two reconstructions. A repeated nearest
        # sample has hard seams. New passes must preserve exact samples
        # and agree across CPU/compute even before the film converges.
        native = frame(384, 216, 384, 1, "off")
        timing.check(game, mode, tmp, run, native)
        exact = Image.open(BytesIO(native)).convert("RGB")
        nearest = Image.new("RGB", (96,54))
        for y in range(54):
            for x in range(96):
                nearest.putpixel((x,y),exact.getpixel((x*4+1,y*4+1)))
        expected = nearest.resize(exact.size, Image.Resampling.NEAREST)
        baseline = sum(ImageStat.Stat(ImageChops.difference(exact,expected)).mean)/3
        for rays, count, threshold in [(96,1,.9), (96,2,.6), (96,3,.55), (96,6,.35),
                                        (119,2,.50), (134,2,.46), (182,2,.26)]:
            partial = frame(384,216,rays,count,"off")
            assert difference(partial,native) < threshold * baseline, (mode,rays,count)
            image = Image.open(BytesIO(partial)).convert("RGB")
            if rays == 96:
                for slot in (5,15,7,13,0,10)[:count]:
                    for y in range(slot//4,216,4):
                        for x in range(slot%4,384,4):
                            assert image.getpixel((x,y)) == exact.getpixel((x,y))
            if mode=="software":
                reconstruction[rays,count] = image
            else:
                delta = ImageChops.difference(reconstruction[rays,count],image)
                failures = sum(n for i,n in enumerate(delta.histogram()) if i%256>3)
                assert failures<100, (count,failures)

        # A static foreground edge can cross the jittered ray between
        # samples. Temporal integration must still match simultaneous SSAA.
        reference = frame(320, 180, 320, 1, "ssaa4")
        accumulated = frame(320, 180, 320, 4, "taa")
        delta = ImageChops.difference(*[Image.open(BytesIO(x)).convert("RGB")
                                        for x in (reference, accumulated)])
        assert max(peak for _, peak in delta.getextrema()) <= 2, delta.getextrema()
        assert frame(320, 180, 127, 36, "taa") == accumulated, mode
        for w, h, n, passes, count, aa in [
            (320, 180, 160, 4, 1, "off"),
            (321, 179, 120, 9, 1, "fxaa"),
            (320, 180, 160, 4, 3, "taa"),
            (384, 216, 96, 16, 1, "ssaa2"),
            (192, 108, 96, 4, 1, "ssaa4"),
        ]:
            expected = frame(w, h, w, count, aa)
            assert frame(w, h, n, count * passes, aa) == expected, (mode, w, h, n, aa)
        for step in [5, 6, 7]:
            # One frame at the destination, after changing a material, a light,
            # then the camera. No previous colour should survive that edit.
            previous = frame(320, 180, 160, step, "taa", True, fx=2)
            cut = frame(320, 180, 160, step, "taa", True, step, fx=2)
            assert previous == cut, (step, mode)
        # Compare a slow pan with a cold frame at the same position. The
        # reference traces four rays for every output pixel. After stopping
        # or cutting, the two paths must converge exactly.
        ref = frame(320, 180, 320, 12, "ssaa4", True, 12, fx=2)
        for rays in [160, 320]:
            pan = frame(320, 180, rays, 12, "taa", True, fx=2)
            cold = frame(320, 180, rays, 12, "taa", True, 12, fx=2)
            assert difference(pan, ref) < difference(cold, ref), (mode, rays)
        assert frame(320, 180, 160, 16, "taa", True, fx=2) == cold
        assert frame(320, 180, 160, 17, "taa", True, fx=2) == frame(320, 180, 160, 17, "taa", True, 17, fx=2)
        if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
            print(run("node", source.with_name("browser.mjs"), project / "build/web",
                      "refine", mode=mode))
