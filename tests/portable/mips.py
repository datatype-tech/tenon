"""Run a packed mip chain on Linux, Windows, WebGPU and offline Wasm."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


cli = Path(sys.argv[1]).resolve()
sdk = Path(__file__).resolve().parents[2]
source = sdk / "samples/meridian/assets/fern_02/opacity.png"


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
    assert "Leaves | 14 frames" in log, log
    frames = [e["args"] for e in json.loads(trace.read_text())["traceEvents"] if e["name"] == "trace"]
    mips = [row["mips"] for row in frames]
    assert len(mips) == 14
    assert mips[4]["staged"] == 65536
    assert mips[0]["bytes"] == mips[6]["bytes"] == mips[12]["bytes"] == 21844
    assert mips[5]["bytes"] == mips[11]["bytes"] == 5592404
    assert mips[-1]["drops"] == 8 and mips[-1]["promotions"] == 9
    assert all(m["spent"] <= 1 and m["count"] == 1 and not m["failed"] for m in mips)
    if renderer == "gpu":
        sizes = [row["buffers"]["texture"] for row in frames]
        amounts = [(row["buffers"]["textureWritten"], row["buffers"]["textureCopied"]) for row in frames]
        assert amounts[:7] == [(21844,0),(65536,21844),(262144,87380),(1048576,349524),
                               (0,0),(4194304,1398100),(0,21844)], amounts
        assert sizes[5] >= 5592404 and sizes[0] == sizes[6] < 30000, sizes
    print(name, renderer, mips[-1])


with tempfile.TemporaryDirectory(prefix="tenon-mips-") as work:
    root = Path(work)
    project = root / "Leaves"
    run(cli, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"), project / "game.bid")
    (project / "assets").mkdir(exist_ok=True)
    (project / "sources").mkdir()
    shutil.copyfile(source, project / "sources/fern-original.png")
    (project / "tenon.imports").write_text(json.dumps({"schema":1, "rules":[
        dict(tool="mipmap", space=space, source="sources/fern-original.png", output="assets/"+name+".tvt")
        for space, name in (("srgb", "Leaf"), ("linear", "Shade"))]}))
    (project / "tenon.stream").write_text("assets/Leaf.tvt\nassets/Shade.tvt\n")
    for target in ("linux-live", "windows", "web"):
        log = run(cli, "build", project, "--release", "--target", target)
        assert ("2 updated" if target == "linux-live" else "0 updated") in log, log
        for output in (project / "build" / target).glob("game*"):
            if output.is_file():
                assert b"fern-original.png" not in output.read_bytes()
    run(cli, "package", project, "--target", "web", "-o", root / "Leaves.html")
    moved = (project / "build").rename(root / "Moved 叶片")
    shutil.rmtree(project)
    names = (moved / "web/pages/index.txt").read_text().splitlines()
    assert len(names) == 8  # two identical high-resolution blocks shared by the two chains
    for target in ("linux-live", "windows", "web"):
        pages = moved / target / "pages"
        assert sorted(p.name for p in pages.glob("*.tpg")) == names
        assert max((pages / p).stat().st_size for p in names) == 65536
    play("Linux", "software", moved / "linux-live/game")
    if os.environ.get("TENON_TEST_RENDERER") == "gpu":
        play("Linux", "gpu", moved / "linux-live/game")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        play("Windows", "software", "xvfb-run", "-a", wine, moved / "windows/game.exe")
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        print(run("node", Path(__file__).with_name("stream.mjs"), moved / "web", root / "Leaves.html", "mips"))
