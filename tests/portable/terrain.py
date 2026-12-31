"""Exercise a page cut, a camera jump, explicit invalidation and a cluster proxy."""
import os
from pathlib import Path
from PIL import Image
import shutil
import subprocess
import sys
import tempfile


def run(*args, ok=True):
    p = subprocess.run(args, capture_output=True, text=True, cwd=root, env=env, timeout=240)
    assert (p.returncode == 0) == ok, (p.args,p.returncode,p.stdout,p.stderr)
    return p.stdout


def coverage(path):
    # The environment is pure red. Every pixel should hit an opaque green
    # tile, including all the boundaries between levels and the screen edge.
    with Image.open(root/path) as photo:
        assert photo.size == (192,120)
        assert all(g>r for r,g,b in photo.convert("RGB").getdata()), path


def play(cmd, name, *mode):
    buf = []
    for tick in [1,3,4,6]:
        path = f"{name}-{tick}.png"
        log = run(*cmd, "--width", "192", "--height", "120", "--ticks", str(tick),
                  "--stride", "1", "--no-audio", "--detail-px", "2.25", "--capture", path, *mode)
        assert "model triangles 146/2048" in log and f"Paged hill | {tick} frames" in log, log
        coverage(path)
        buf.append((root/path).read_bytes())
    assert buf[0] != buf[2]
    for tick in (7, 10, 11, 12, 13):
        path = f"{name}-{tick}.png"
        log = run(*cmd, "--width", "192", "--height", "120", "--ticks", str(tick), "--rays", "192",
                  "--stride", "1", "--aa", "off", "--no-audio", "--detail-px", "2.25", "--capture", path, *mode)
        if tick == 7:
            with Image.open(root/path) as image:
                assert sum(r>g for r,g,b in image.convert("RGB").getdata())>40
        else:
            assert log.count("Joined hill | 56 vertices") == min(11,tick)-8, log
            coverage(path)
    return buf


env = dict(os.environ, SDL_VIDEODRIVER="x11", SDL_AUDIODRIVER="dummy",
           LIBGL_ALWAYS_SOFTWARE="1", WINEDEBUG="-all")
with tempfile.TemporaryDirectory(prefix="tenon-pages-") as tmp:
    root = Path(tmp)
    project = root / "Hill"
    cli = Path(sys.argv[1]).resolve()
    run(cli, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"),project/"game.bid")
    run(cli, "build", project, "--target", "linux-live", "--release")
    linux = project/"build/linux-live/game"
    log = run(linux, "--headless", "--ticks", "1")
    assert "model triangles 2048/2048" in log
    for k in ("65","nan","-0.1"):
        run(linux, "--headless", "--detail-px", k, ok=False)
    play([linux],"sw","--headless")
    if env.get("TENON_TEST_RENDERER")=="gpu" and shutil.which("xvfb-run"):
        play(["xvfb-run","-a",linux],"gl","--renderer","gpu","--fx","2")
    run(cli, "build", project, "--target", "windows", "--release")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        env.setdefault("WINEPREFIX",str(root/"wine"))
        play(["xvfb-run","-a",wine,project/"build/windows/game.exe"],"windows","--headless")
    run(cli, "build", project, "--target", "web", "--release")
    if shutil.which("node") and shutil.which(env.get("CHROME", "google-chrome")):
        for mode in ("terrain", "joins", "spans"):
            print(run("node", Path(__file__).with_name("browser.mjs").resolve(), project/"build/web", mode))
