"""Check region chunk integrity, prefetch and eviction after moving the published games."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


cli = Path(sys.argv[1]).resolve()
source = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(source / "tests/cli"))
from regions import project  # noqa: E402
gpu = os.environ.get("TENON_TEST_RENDERER") == "gpu"


def run(*cmd):
    env = dict(os.environ, WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(root / "wine"))
    p = subprocess.run(cmd, cwd=root, capture_output=True, env=env, text=True, timeout=260)
    assert p.returncode == 0, (cmd, p.returncode, p.stdout, p.stderr)
    return p.stdout


def play(name, *cmd):
    trace = name + ".json"
    renderer = "gpu" if gpu and name == "linux" else "software"
    log = run(*cmd, "--headless", "--width", "240", "--height", "135", "--rays", "128",
              "--ticks", "56", "--stride", "1", "--no-audio", "--debug", "--trace", trace,
              "--capture", name + ".png", "--renderer", renderer)
    assert "3 swaps | East | warm 1 | bytes 410987" in log, log
    events = json.loads((root / trace).read_text())["traceEvents"]
    samples = [e["args"]["regions"] for e in events if e["name"] == "trace"]
    assert len(samples) == 56 and samples[-1]["files"] == 4
    assert all(s["spent"] <= 1 and s["entities"] <= 1 and s["bytes"] <= s["budget"] == 196608 for s in samples)
    assert all(s["sources"] == s["requested"] == 3 and s["prefetchErrors"] == 0 for s in samples[:53])
    assert samples[31]["resident"] == samples[52]["resident"] == 2
    assert samples[31]["done"] == samples[31]["total"] == 6
    assert samples[31]["prepared"] == 1 and samples[52]["prepared"] == 1
    assert samples[-1]["modelHits"] == samples[-1]["modelMisses"] == 1
    assert samples[-1]["reusedVertices"] > 0 and samples[-1]["modelSaved"] > 0
    assert all(0 <= sample["modelBytes"] <= sample["modelBudget"] == 256 * 1024 for sample in samples)
    assert samples[-1]["hits"] == 2 and samples[-1]["failed"] == 1
    assert all(not samples[i]["entities"] and not samples[i]["spent"] for i in (32, 53))
    assert samples[0]["pending"] and samples[31]["evicted"] and samples[-1]["readBytes"] == 410987


with tempfile.TemporaryDirectory(prefix="tenon-world-") as work:
    root = Path(work)
    game = root / "River"
    run(cli, "init", game)
    file, data = project(game)
    data.update(prepare=1, budget_kib=192, carry=[dict(name="Lane__Wall", pose="world")])
    (file.parent / "Corner.tnm").write_text("""level Corner {
        entity Wall { type=box; pos=1,0,0; size=0.4,0.9,1.0; color=0.4,0.28,0.2; }
    }""")
    for i, region in enumerate(data["regions"][:2]):
        region["layers"] = [dict(name="Lane", level="Corner.tnm", pos=[-2.5+i, 0, 0])]
    data["regions"].append(dict(name="Cargo", level="Corner.tnm", x=40, radius=4, files=["crate.glb"]))
    file.write_text(json.dumps(data))
    template = file.parent / "zones.json"
    template.write_text(json.dumps({**data, "regions": [
        {k: v for k, v in row.items() if k != "files"} for row in data["regions"][:3]]}))
    planned = file.parent / "Verified.tnw"
    run(cli, "assets", game, "--world", template, "-o", planned)
    for a, b in zip(json.loads(planned.read_bytes())["regions"], data["regions"]):
        assert a["name"] == b["name"] and a["files"] == sorted(b["files"])
    assert json.loads(planned.read_bytes())["prepare"] == 1
    assert json.loads(planned.read_bytes())["carry"] == data["carry"]
    template.unlink()
    planned.unlink()
    shutil.copyfile(Path(__file__).with_suffix(".bid"), game / "game.bid")
    key = sha256((file.parent / "east.jpg").read_bytes()[:65536]).hexdigest() + ".tpg"
    for target in ("linux-live", "web", "windows"):
        run(cli, "build", game, "--target", target, "--release")
    standalone = root / "River.html"
    run(cli, "package", game, "--target", "web", "-o", standalone)
    release = (game / "build").rename(root / "River moved")
    shutil.rmtree(game)
    for name in ("linux-live", "web", "windows"):
        base = release / name / "pages"
        assert (base / key).is_file()
        assert len(list(base.glob("*.tpg"))) == 8
    play("linux", release / "linux-live/game")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        play("windows", "xvfb-run", "-a", wine, release / "windows/game.exe")
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        print(run("node", source / "tests/portable/regions.mjs", release / "web", key, standalone))
