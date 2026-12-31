"""Render a moving UV request window in the Windows, Linux and Web players."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

cli = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cli"))
from mipstream import gradient


def run(*args):
    env = dict(os.environ, WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(root / "wine"))
    p = subprocess.run(args, cwd=root, text=True, capture_output=True, env=env, timeout=260)
    assert p.returncode == 0, (args, p.returncode, p.stdout, p.stderr)
    return p.stdout


def play(name, renderer, *cmd):
    trace = root / (name + renderer + ".json")
    log = run(*cmd, "--ticks", "14", "--headless", "--debug", "--stride", "1", "--rays", "128",
              "--width", "240", "--height", "135", "--renderer", renderer, "--no-audio", "--trace", trace.name)
    assert "Pages | 14 frames" in log, log
    frames = [e["args"] for e in json.loads(trace.read_text())["traceEvents"] if e["name"] == "trace"]
    mips = [row["mips"] for row in frames]
    assert [m["tiles"] for m in mips] == [0, 1, 2, 3, 3, 2, 3, 4, 4, 4, 0, 1, 2, 3], mips
    assert [mips[k]["bytes"] for k in (0, 3, 9, 10, 13)] == [3224, 44440, 60824, 3224, 44440]
    assert all(m["spent"] <= 1 and not m["failed"] and m["tableBytes"] == 92 for m in mips)
    surveys = [m["coverage"] for m in mips]
    assert all(not p["omitted"] and len(p["maps"]) == 1 for p in surveys)
    assert surveys[0]["maps"][0]["runs"] == "23x"
    first, other, idle, final = (surveys[k]["maps"][0] for k in (3, 9, 10, 13))
    assert first["runs"] == final["runs"] != other["runs"]
    assert first["material"] == 1 and first["slot"] == 0
    assert first["requests"] == [[0, 0, 1, 512], [0, 2, 1, 512]]
    assert not idle["requests"] and not idle["extraRequests"]
    edge = final["requests"][0][-1]
    assert 0 < edge <= 8192 and final["requests"] == [[0, 0, 1, edge], [0, 2, 1, edge]]
    assert surveys[3]["maps"][0]["runs"] == "1r14x1r5x1r1x"
    if renderer == "gpu":
        startup = [row["pipelines"] for row in frames if "pipelines" in row]
        assert len(startup) == 1 and startup[0]["created"] == 4 and 0 <= startup[0]["valid"] <= 4
        sizes = [(r["buffers"]["textureWritten"], r["buffers"]["textureCopied"]) for r in frames]
        assert sizes[4] == sizes[9] == (0, 0), sizes
        assert sizes[10][0] == 92 and sizes[10][1] == 3132, sizes
        assert all(w <= 92+16384 for w, _ in sizes[1:]), sizes
    assert not any(m["feedbackBytes"] for m in mips)
    guided = root / (name + renderer + "-feedback.json")
    run(*cmd, "--ticks", "8", "--headless", "--debug", "--demo", "--stride", "1", "--rays", "128",
        "--width", "240", "--height", "135", "--renderer", renderer, "--no-audio", "--trace", guided.name)
    rows = [e["args"]["mips"] for e in json.loads(guided.read_text())["traceEvents"] if e["name"] == "trace"]
    assert len(rows) == 8 and rows[-1]["bytes"] == 44452
    assert all(m["feedbackBytes"] == 4 and m["tableBytes"] == 104 for m in rows)
    assert not rows[0]["sampled"] and rows[1]["sampled"] == rows[1]["prioritized"] == 1
    assert rows[-1]["tiles"] == 3 and rows[-1]["spent"] == 0
    print(name, renderer, rows[1])


with tempfile.TemporaryDirectory(prefix="tenon-tiles-") as work:
    root = Path(work)
    project = root / "Leaves"
    run(cli, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"), project / "game.bid")
    (project / "assets").mkdir(exist_ok=True)
    (project / "sources").mkdir()
    (project / "sources/ramp.png").write_bytes(gradient())
    (project / "tenon.imports").write_text(json.dumps({"schema":1, "rules":[
        dict(tool="mipmap", tiles=True, source="sources/ramp.png", output="assets/Ink.tvt")]}))
    (project / "tenon.stream").write_text("assets/Ink.tvt\n")
    for target in ("linux-live", "windows", "web"):
        print(run(cli, "build", project, "--release", "--target", target))
    run(cli, "package", project, "--target", "web", "-o", root / "Ink.html")
    moved = (project / "build").rename(root / "Moved 试样")
    shutil.rmtree(project)
    names = (moved / "web/pages/index.txt").read_text().splitlines()
    assert len(names) == 23, len(names)
    for target in ("linux-live", "windows", "web"):
        pages = moved / target / "pages"
        assert sorted(p.name for p in pages.glob("*.tpg")) == names
        assert max((pages / p).stat().st_size for p in names) < 16500
    play("Linux", "software", moved / "linux-live/game")
    if os.environ.get("TENON_TEST_RENDERER") == "gpu":
        play("Linux", "gpu", moved / "linux-live/game")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        play("Windows", "software", "xvfb-run", "-a", wine, moved / "windows/game.exe")
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        print(run("node", Path(__file__).with_name("stream.mjs"), moved / "web", root / "Ink.html", "tiles"))
