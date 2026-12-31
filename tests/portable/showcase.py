"""Package user-editable Bid scenes and compare the fixed-step tour with the SDK."""
import os
import ctypes.util
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
cli = Path(sys.argv[1]).resolve()
env = dict(os.environ, WINEDEBUG="-all", LIBGL_ALWAYS_SOFTWARE="1",
           SDL_VIDEODRIVER="x11", SDL_AUDIODRIVER="dummy")
gpu = env.get("TENON_TEST_RENDERER") == "gpu"


def run(*args, timeout=240):
    proc = subprocess.run(args, cwd=root, env=env, capture_output=True, text=True, timeout=timeout)
    print(proc.stdout, flush=True)
    assert proc.returncode == 0, (args, proc.stdout, proc.stderr)
    return proc.stdout


def check(name, *args):
    log = run(*args, "--headless", "--demo", "--ticks", "1620", "--stride", "90",
              "--fx", "2", "--width", "320", "--height", "180",
              "--capture", name + ".png", "--record", name + ".tnr")
    assert "Showcase | gallery | 1620 ticks | 9 / 9" in log
    assert (root / (name + ".tnr")).read_bytes() == tape.read_bytes()
    result = root / (name + ".png")
    assert result.stat().st_size > 4096
    return result.read_bytes()


with tempfile.TemporaryDirectory(prefix="tenon-showcase-") as tmp:
    root = Path(tmp)
    project = root / "Exhibits"
    run(cli, "init", project, "--template", "showcase")
    assert (project / "assets/Watch.json").is_file()
    assert (project / "game/showcase.bid").is_file()
    assert 'import("game.' in (project / "main.bid").read_text()
    tape = root / "native.tnr"
    run(cli, "play", "--game", "showcase", "--headless", "--backend", "cpu",
        "--demo", "--quality", "live", "--fps", "1", "--width", "160", "--height", "90",
        "--record", tape, "-o", "sdk.png")
    run(cli, "build", project, "--target", "linux-live", "--release")
    linux = check("linux", project / "build/linux-live/game")
    run(cli, "build", project, "--target", "windows", "--release")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        env.setdefault("WINEPREFIX", str(root / "wine"))
        sdk = here.parent.parent
        run(os.getenv("TENON_WIN_CC", "x86_64-w64-mingw32-gcc"),
            "-std=gnu17", "-O2", "-Wall", "-Werror", "-DTENON_PORTABLE=1",
            "-I" + str(sdk / "portable/src"), "-I" + str(sdk / "native"),
            here / "ime_win.c", sdk / "portable/src/text_win.c", sdk / "portable/src/text_events.c",
            "-static", "-luser32", "-limm32", "-o", "ime.exe")
        run("xvfb-run", "-a", wine, root / "ime.exe")
        win = check("windows", "xvfb-run", "-a", wine, project / "build/windows/game.exe")
        if linux != win:
            # CRT math differences can move edge pixels. Image codecs can differ.
            from PIL import Image, ImageChops, ImageStat
            with Image.open(root / "linux.png") as a, Image.open(root / "windows.png") as b:
                delta = ImageChops.difference(a.convert("RGB"), b.convert("RGB"))
                assert max(ImageStat.Stat(delta).mean) < .5
    if shutil.which("xvfb-run") and ctypes.util.find_library("Xtst"):
        env["TENON_PRIVATE_XVFB"] = "1"
        x = ["xvfb-run", "-a", sys.executable, "-B", here / "keystrokes.py"]
        run(*x, "full.tnr", cli, "play", "--game", "showcase", "--window",
            "--backend", "cpu", "--quality", "live")
        run(*x, "live.tnr", project / "build/linux-live/game", "--renderer", "software")
        if Path(wine).is_file():
            run(*x, "wine.tnr", wine, project / "build/windows/game.exe", "--renderer", "software")
    run(cli, "build", project, "--target", "web", "--release")
    if shutil.which("node") and shutil.which("google-chrome"):
        env["TENON_TEST_TAPE"] = str(tape)
        for renderer in (["gpu", "software"] if gpu else ["software"]):
            env["TENON_TEST_RENDERER"] = renderer
            # A single process runs multiple pages. Each page still has a 75 s no-progress limit.
            run("node", here / "browser.mjs", project / "build/web", "showcase", timeout=480)
