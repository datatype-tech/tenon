"""Compile a standalone project and compare three OS targets with the full renderer."""
import json
import time
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import live_archive
from PIL import Image, ImageChops, ImageStat, features

env = dict(os.environ, WINEDEBUG="-all", VK_DRIVER_FILES="/invalid", SDL_AUDIODRIVER="dummy")
expected = "Meridian | 840 ticks | 3/3 seals | solved"


def run(*args, timeout=300, folder=None, expect=0):
    done = subprocess.run(args, cwd=folder or root, text=True, env=env, timeout=timeout, capture_output=True)
    log = done.stdout + done.stderr
    print(log, flush=True)
    assert done.returncode == expect, (done.returncode, args)
    return log


def paced(tag, *cmd):
    args = [*base, "--renderer", "software", "--demo", "--no-audio", "--rays", "144",
            "--stride", "8", "--ticks", "19"]
    start = time.monotonic()
    path = tag + "-paced.json"
    run(*cmd, *args, "--realtime", "--trace", path, "--capture", tag + "-paced.png")
    assert time.monotonic() - start >= .27
    stages = json.loads((root / path).read_text())["traceEvents"]
    budgets = [s["args"]["stepBudget"] for s in stages if s.get("cat") == "tenon" and s.get("name") == "trace"]
    assert budgets == [8, 8, 3], budgets
    run(*cmd, *args, "--capture", tag + "-flat.png")
    assert (root / (tag + "-paced.png")).read_bytes() == (root / (tag + "-flat.png")).read_bytes()


def marble(path):
    with Image.open(path) as picture:
        w, h = picture.size
        sample = [picture.getpixel((x, y))[1] for x in range(int(w*.46), int(w*.50))
                  for y in range(int(h*.29), int(h*.46))]
        assert sum(sample) > 50 * len(sample) and max(sample) - min(sample) > 12, path


def camera(tag, *cmd, tick="2"):
    # Use the web player's small adaptive lattice. The still itself must use
    # the full sensor size. The log distinguishes a GPU pass from CPU rays.
    shot = root / f"camera-{tag}.png"
    log = run(*cmd, "--headless", "--width", "192", "--height", "108", "--rays", "96",
              "--ticks", tick, "--stride", "1", "--fx", "2", "--no-audio", "--renderer", "gpu",
              "--photo", "1", "--photo-bounces", "3", "--capture", shot)
    assert "Vulkan path tracing" in log
    marble(shot)
    return shot


def compare(a, b):
    with Image.open(a) as first, Image.open(b) as second:
        assert first.size == second.size == (192, 108)
        diff = ImageChops.difference(first.convert("RGB"), second.convert("RGB"))
        mean = ImageStat.Stat(diff).mean
        print("Camera", a.name, b.name, mean)
        assert max(mean) < 1., mean


def wall(renderer):
    # Same out-of-focus receiver and four sparse passes as meridian.mjs.
    path = root / f"wall-{renderer}.png"
    run(live, "--headless", "--renderer", renderer, "--no-audio", "--width", "768",
        "--height", "432", "--rays", "192", "--fx", "2", "--aa", "taa", "--stride", "1",
        "--ticks", "4", "--capture", path)
    with Image.open(path) as image:
        region = image.crop((48, 68, 168, 143)).getchannel("G")
        green = region.load()
        residual = [(green[x, y] - (green[x-1, y] + green[x+1, y] +
                                    green[x, y-1] + green[x, y+1]) / 4) ** 2
                    for y in range(1, 74) for x in range(1, 119)]
        rms = (sum(residual) / len(residual)) ** .5
        assert 40 < ImageStat.Stat(region).mean[0] < 80 and .1 < rms < .82, (renderer, rms)


with tempfile.TemporaryDirectory(prefix="tenon-meridian-") as folder:
    root = Path(folder)
    project = root / "Project 子午庭"
    app = Path(sys.argv[1]).resolve()
    run(app, "init", project, "--template", "meridian")
    run(app, "package", project, "--target", "all", "-o", root / "Release")
    credits = (project / "assets/CREDITS.txt").read_bytes()
    shutil.rmtree(project)
    game = (root / "Release").rename(root / "Moved")
    samples = game / "linux/share/tenon/samples"
    assert (samples / "game/fonts/DejaVu-LICENSE").is_file()
    assert not (samples / "library").exists() and not (samples / "meridian").exists()
    assert not (samples / "game/audio/lantern.ogg").exists()
    for platform in ("windows", "web"):
        assert (game / platform / "licenses/Project.txt").read_bytes() == credits
    for platform in ("windows", "linux", "web"):
        assert (game / platform / "licenses/meshoptimizer.txt").is_file()
    for platform in ("windows", "linux"):
        assert list((game / platform).rglob("Panel.txt")), platform
    assert not list((game / "web").rglob("Panel.txt"))
    base = ["--headless", "--width", "320", "--height", "180"]
    log = run(game / "linux/bin/game", *base, "--backend", "cpu", "--demo", "--quality", "live",
              "--fps", "1", "--record", "full.tnr", "-o", "full.png")
    assert expected in log
    live = game / "linux/bin/game-live"
    paced("linux", live)
    live_archive.cpu(root, live, lambda folder, *args, **kw: run(*args, folder=folder, **kw))
    opts = [*base, "--ticks", "840", "--stride", "120", "--demo"]
    assert expected in run(live, *opts, "--record", "live.tnr", "--capture", "live.png")
    tape = (root / "full.tnr").read_bytes()
    assert (root / "live.tnr").read_bytes() == tape
    run(live, *base, "--ticks", "2", "--capture", "start.png")
    marble(root / "start.png")
    wall("software")
    photo = [*base, "--ticks", "2", "--photo", "2", "--no-audio", "--capture"]
    for n in (1, 4):
        env["TENON_SOFTWARE_THREADS"] = str(n)
        run(live, *photo, f"photo{n}.png")
    assert (root / "photo1.png").read_bytes() == (root / "photo4.png").read_bytes()
    assert (root / "photo1.png").read_bytes() != (root / "start.png").read_bytes()
    marble(root / "photo1.png")
    for quality in ("1", "2"):
        run(live, *base, "--ticks", "2", "--fx", quality, "--capture", f"fx{quality}.png")
    assert (root / "start.png").read_bytes() == (root / "fx2.png").read_bytes()
    assert (root / "start.png").read_bytes() != (root / "fx1.png").read_bytes()
    gpu = env.get("TENON_TEST_RENDERER") == "gpu" and shutil.which("xvfb-run")
    if gpu:
        env.pop("VK_DRIVER_FILES")
        wall("gpu")
        vulkan = camera("linux", live)
        video = ["--ticks", "2", "--renderer", "gpu", "--no-audio", "--capture", "gl.png"]
        run("xvfb-run", "-a", "env", "SDL_VIDEODRIVER=x11", "LIBGL_ALWAYS_SOFTWARE=1",
            live, *base[1:], *video)
        with Image.open(root / "start.png") as a, Image.open(root / "gl.png") as b:
            diff = ImageChops.difference(a.convert("RGB"), b.convert("RGB"))
            assert max(ImageStat.Stat(diff).mean) < 10
            assert max(ImageStat.Stat(diff.crop((120, 40, 182, 132))).mean) < 11

    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        env.setdefault("WINEPREFIX", str(root / "wine"))
        exe = game / "windows/game.exe"
        paced("windows", "xvfb-run", "-a", wine, exe)
        if gpu:
            compare(vulkan, camera("wine", "xvfb-run", "-a", wine, exe))
        # At 37 degrees the two runtimes' float tangents differ by one ULP.
        # This size and four moving TAA frames expose that rounding drift.
        lens = ["--headless", "--renderer", "software", "--width", "384", "--height", "216",
                "--rays", "native", "--ticks", "24", "--stride", "6", "--demo", "--fx", "2",
                "--aa", "taa", "--lod", "2", "--no-audio", "--capture"]
        run(live, *lens, "lens-linux.png")
        run("xvfb-run", "-a", wine, exe, *lens, "lens-win.png")
        assert (root / "lens-linux.png").read_bytes() == (root / "lens-win.png").read_bytes()
        run("xvfb-run", "-a", wine, exe, *photo, "photo-win.png")
        marble(root / "photo-win.png")
        with Image.open(root/"photo1.png") as a, Image.open(root/"photo-win.png") as b:
            assert max(ImageStat.Stat(ImageChops.difference(a.convert("RGB"), b.convert("RGB"))).mean) < 1.0
        assert expected in run("xvfb-run", "-a", wine, exe, *opts, "--record", "windows.tnr")
        assert (root / "windows.tnr").read_bytes() == tape
        assert expected in run("xvfb-run", "-a", wine, exe, *base, "--replay", "full.tnr",
                               "--ticks", "840", "--stride", "120", "--capture", "windows.png")
    if shutil.which("xvfb-run") and features.check_feature("xcb"):
        panel = ["env", "TENON_PRIVATE_XVFB=1", "xvfb-run", "-a", "-s", "-screen 0 1280x720x24",
                 sys.executable, "-B", Path(__file__).with_name("panel.py").resolve()]
        run(*panel, live)
        if Path(wine).is_file():
            run(*panel, wine, exe)
    if shutil.which("node") and shutil.which("google-chrome"):
        env["TENON_TEST_TAPE"] = str(root / "full.tnr")
        run("node", Path(__file__).with_name("browser.mjs"), game / "web", "meridian", root, timeout=600)
        marble(root / "atrium.png")
        marble(root / "photo-web.png")
        if gpu:
            tick = (root / "photo-tick.txt").read_text()
            reference = vulkan if tick == "2" else camera("same-tick", live, tick=tick)
            compare(reference, root / "photo-web.png")
