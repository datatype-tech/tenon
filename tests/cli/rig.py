"""Move, inspect, pack and reload an animated model plus its retargeted controls."""
import json
from pathlib import Path
import subprocess
import shutil
import sys
import tempfile
from zipfile import ZipFile


app = Path(sys.argv[1]).resolve()
root = Path(__file__).resolve().parents[2]


def run(*args, status=0):
    result = subprocess.run([app, *args], text=True, capture_output=True, timeout=45)
    assert result.returncode == status and "Traceback" not in result.stderr, (
        args, result.returncode, result.stderr[:450], result.stdout[-450:])
    return result.stdout


def game(folder):
    assets = folder / "assets"
    assets.mkdir(parents=True)
    (folder / "main.bid").touch()
    (folder / "bid.mod").touch()
    return assets


def strict(folder, ok=True):
    return json.loads(run("assets", folder, "--strict", "--json", status=0 if ok else 1))


def write(file, doc):
    file.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")


with tempfile.TemporaryDirectory(prefix="tenon-rig-") as d:
    here = Path(d)
    project = here / "Project"
    assets = game(project)
    for name in ("来源", "表演", "角色"):
        (assets / name).mkdir()
    rig = assets / "表演/Reach.rig.json"
    actor = assets / "角色/Actor.glb"
    source = assets / "来源/Model.glb"
    model = root / "samples/library/characters/Courier_L2.glb"
    shutil.copyfile(model, actor)
    shutil.copyfile(model, source)
    doc = json.loads((root / "templates/motion/Courier.rig.json").read_text())
    doc["model"] = "../角色/Actor.glb"
    doc["transfer"] = dict(model="../来源/Model.glb", clip="Walk", bones={"HandR": ""})
    doc["controls"][0]["weight"] = 1
    write(rig, doc)
    assert "3 controls" in run("motion", actor, "--check-rig", rig)
    assert "assets/表演/Reach.rig.json" in run("preflight", project, "--json")
    graph = strict(project)
    assert {e["field"] for e in graph["edges"]} >= {"rig", "transfer"}
    before = {p: p.read_bytes() for p in (actor, source)}
    run("assets", project, "--move", "assets/来源/Model.glb", "assets/Source.glb")
    run("assets", project, "--move", "assets/表演/Reach.rig.json", "assets/Reach.rig.json")
    rig = assets / "Reach.rig.json"
    doc = json.loads(rig.read_text())
    assert doc["model"] == "角色/Actor.glb" and doc["transfer"]["model"] == "Source.glb"
    strict(project)
    assert before[actor] == actor.read_bytes() and before[source] == (assets / "Source.glb").read_bytes()
    pack = here / "Rig.zip"
    run("assets", project, "--pack", "assets/Reach.rig.json", "-o", pack)
    with ZipFile(pack) as contents:
        assert sum(n.endswith(".glb") for n in contents.namelist()) == 2
    installed = here / "Imported"
    other = game(installed)
    run("assets", installed, "--unpack", pack, "--namespace", "Actors")
    new = next(other.rglob("*.rig.json"))
    strict(installed)
    assert "3 controls" in run("motion", new.parent / "角色/Actor.glb", "--check-rig", new)
    assert json.loads(run("preflight", installed, "--json"))["ok"]

    nested = assets / "表演/assets/Copy.rig.json"
    nested.parent.mkdir()
    write(nested, {**doc, "model": "../../角色/Actor.glb",
                   "transfer": {**doc["transfer"], "model": "../../Source.glb"}})
    strict(project)

    link = assets / "loop"
    link.symlink_to(project)
    for name in ("../assets/Source.glb", "missing.glb", "loop/assets/Source.glb"):
        write(rig, {**doc, "model": name})
        assert not json.loads(run("preflight", project, "--json", status=2))["ok"]
        assert strict(project, False)["issues"]
    write(rig, {**doc, "transfer": {**doc["transfer"], "clip": "NotAnAnimation"}})
    assert "clip" in str(strict(project, False)["issues"]).lower()
    write(rig, {**doc, "controls": [dict(name="Invalid", type="turn", bone="Head", keys=[])]})
    assert "invalid control" in run("preflight", project, "--json", status=2)
    assert strict(project, False)["issues"]
    print("Control preflight, pose check, relocation and namespaced import OK")
