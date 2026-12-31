"""Exercise the particle export format, level integration, and strict asset checks."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops

app = Path(sys.argv[1]).resolve()
sdk = Path(__file__).resolve().parents[2]


def run(*args, status=0):
    result = subprocess.run([app, *map(str, args)], capture_output=True, text=True, timeout=60)
    assert result.returncode == status and "Traceback" not in result.stderr, (
        args, result.returncode, result.stderr[:360], result.stdout[-300:])
    return result.stdout


def display(path, t, name):
    dest = path.parent.parent / (name + ".png")
    run("render", "--scene", path, "--quality", "photo", "--width", 160, "--height", 96,
        "--time", t, "--spp", 1, "--backend", "cpu", "-o", dest)
    with Image.open(dest) as image:
        return image.convert("RGB")


def sample(file, *args):
    return json.loads(run("effects", file, *args, "--json"))


def check(project, success=True):
    pre = json.loads(run("preflight", project, "--json", status=0 if success else 2))
    assert pre["ok"] == success and any(f.endswith(".tnfx") for f in pre["checked"])
    return json.loads(run("assets", project, "--strict", "--json", status=0 if success else 1))


with tempfile.TemporaryDirectory(prefix="tenon-fx-") as d:
    project = Path(d) / "Foundry"
    run("init", project, "--template", "scene")
    assets = project / "assets"
    level = assets / "Stage.tnm"
    location = project / "assets/火花.tnfx"
    location.write_text('{"version":1,"emitters":[]}', encoding="utf-8")
    assert sample(location, "--frames", 4)["frames"] == [
        {"tick": tick, "dropped": 0, "data": []} for tick in [0, 120, 240, 360]
    ]
    shutil.copyfile(sdk / "samples/library/effects/Arc.tnfx", location)
    text = (sdk / "samples/levels/Foundry.tnm").read_text(encoding="utf-8")
    text = text.replace("level Foundry", "level Stage", 1).replace("../library/effects/Arc.tnfx", location.name)
    level.write_text(text, encoding="utf-8")
    doc = sample(location, "--frames", 97)
    assert doc["version"] == 1 and doc["stride"] == 14 and doc["duration"] == 3.2
    frames = doc["frames"]
    assert [f["tick"] for f in frames] == list(range(0, 385, 4))
    assert all(len(f["data"]) % 14 == 0 and f["dropped"] == 0 for f in frames)
    assert {1, 2, 3, 0} == set(frames[48]["data"][::14])
    assert sample(location, "--time", 1.6)["frames"][0] == frames[48]
    for args in [("--frames", 0), ("--frames", 1.5), ("--frames", 182),
                 ("--time", 61), ("--fire", "unknown"), ("--json", "--json")]:
        run("effects", location, *args, status=2)
    before = display(level, 1.6, "before")
    assert ImageChops.difference(before, display(level, 0, "still")).getbbox()
    graph = check(project)
    assert any(e["field"] == "src" and e["to"].endswith(location.name) for e in graph["edges"])
    (assets / "Fire").mkdir()
    run("assets", project, "--move", "assets/火花.tnfx", "assets/Fire/Arc.tnfx")
    assert "Fire/Arc.tnfx" in level.read_text(encoding="utf-8")
    check(project)
    assert ImageChops.difference(before, display(level, 1.6, "after")).getbbox() is None
    location = assets / "Fire/Arc.tnfx"
    location.write_text('{"version":1,"emitters":[{"name":"Clap","trigger":"manual","burst":4}]}')
    assert len(sample(location, "--time", 0, "--fire", "Clap")["frames"][0]["data"]) == 4 * 14
    location.write_text('{"version":1,"emitters":[{"name":"Clap","rate":-1}]}')
    assert "invalid emitter" in str(check(project, False)["issues"])
    run("effects", location, status=2)
    print("Particle export, deterministic seek, trigger, preflight, native ray tracing and relocation OK")
