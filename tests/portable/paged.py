"""A camera jump and one page per frame on each exported game target."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from PIL import Image


cli = Path(sys.argv[1]).resolve()
source = Path(__file__).resolve().parents[2]
mesh = source / "samples/meridian/assets/marble_bust_01/marble_bust_01.gltf"
gpu = os.environ.get("TENON_TEST_RENDERER") == "gpu"


def run(*cmd, mode=None):
    env = dict(os.environ, WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(root / "wine"))
    if mode:
        env["TENON_TEST_RENDERER"] = mode
    result = subprocess.run(cmd, cwd=root, capture_output=True, env=env, text=True, timeout=260)
    assert result.returncode == 0, (cmd, result.returncode, result.stdout, result.stderr)
    return result.stdout


def play(exe, name, renderer):
    path = name + "-" + renderer + ".png"
    trace = path + ".json"
    log = run(*exe, "--trace", trace, "--headless", "--width", "240", "--height", "135", "--rays", "128",
              "--ticks", "8", "--stride", "1", "--no-audio", "--debug", "--capture", path,
              "--renderer", renderer)
    assert "Marble | 8 frames" in log and "pages 7/525" in log, log
    assert ("Vulkan RT" if renderer == "gpu" else "CPU RT") in log, log
    if renderer == "gpu":
        data = json.loads((root / trace).read_text("utf-8"))
        pools = [e["args"]["pool"] for e in data["traceEvents"] if e["name"] == "trace"]
        assert [p["budget"] for p in pools] == [128] * 6 + [69, 128]
        assert pools[6]["capacity"] == 69 and pools[7]["active"] > 69
        assert all(p["binding"] >= p["capacity"]*4608 and p["fixed"] > 0 for p in pools)
        assert all(0 <= p["heapBudget"] and 0 <= p["heapUsage"] for p in pools)
        assert all(p["active"] <= p["resident"] <= p["capacity"] <= p["budget"] for p in pools)
        assert pools[1]["evictions"] > 0
        assert pools[2]["hits"] == pools[2]["active"] and pools[2]["written"] == 0
        assert 0 < pools[3]["written"] < 2196 * 144 and 0 < pools[3]["hits"] < 69
    with Image.open(root / path) as pic:
        assert pic.size == (240, 135)
        assert len(pic.convert("RGB").getcolors(240 * 135)) > 100
    print(name, renderer, log.splitlines()[-1])


with tempfile.TemporaryDirectory(prefix="tenon-virtual-") as work:
    root = Path(work)
    project = root / "Marble"
    run(cli, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"), project / "game.bid")
    (project / "assets").mkdir(exist_ok=True)
    run(cli, "cluster", mesh, "-o", project / "assets/Marble.tvg")
    build = project / "build"
    run(cli, "build", project, "--target", "linux-live", "--release")
    run(cli, "build", project, "--target", "windows", "--release")
    run(cli, "build", project, "--target", "web", "--release")
    shutil.rmtree(project / "assets")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    for render in (["software", "gpu"] if gpu else ["software"]):
        play([build / "linux-live/game"], "Linux", render)
        if Path(wine).is_file() and shutil.which("xvfb-run"):
            play(["xvfb-run", "-a", wine, build / "windows/game.exe"], "Windows", render)
        if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
            print(run("node", source / "tests/portable/browser.mjs", build / "web", "paged", mode=render))
