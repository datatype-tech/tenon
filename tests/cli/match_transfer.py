"""Check retargeted library dependencies, explicit pose inputs and namespaced reimport."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

APP = Path(sys.argv[1]).resolve()
SDK = Path(__file__).resolve().parents[2]


def run(*args, status=0):
    child = subprocess.run([APP, *args], capture_output=True, text=True, timeout=90)
    assert child.returncode == status, (args, child.returncode, child.stderr[:500], child.stdout[-500:])
    return child.stdout


def write(path, doc):
    path.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")


def project(root):
    (root / "assets").mkdir(parents=True)
    (root / "bid.mod").touch()
    (root / "main.bid").touch()
    return root / "assets"


def check(root, valid=True):
    result = run("assets", root, "--strict", "--json", status=0 if valid else 1)
    if not valid:
        assert json.loads(result)["issues"]
    return json.loads(result)


def alternate(path):
    """Keep binary glTF offsets fixed when changing names and animated bone proportions."""
    original = (SDK / "samples/library/characters/Courier_L1.glb").read_bytes()
    length = int.from_bytes(original[12:16], "little")
    raw = original[20:20+length].replace(b'"Root"', b'"Base"').replace(b'"FootL"', b'"Ankle"')
    raw = raw.replace(b'"Run"', b'"Jog"').replace(b'-0.361,', b'-0.419,')
    assert len(raw) == length and json.loads(raw)["nodes"][29]["name"] == "Ankle"
    path.write_bytes(original[:20] + raw + original[20+length:])


with tempfile.TemporaryDirectory(prefix="tenon-motion-pair-") as temp:
    base = Path(temp)
    root = base / "Motion"
    assets = project(root)
    (assets / "跑步").mkdir()
    model = assets / "Courier.glb"
    runner = assets / "跑步/来源.glb"
    alternate(runner)
    shutil.copyfile(SDK / "samples/library/characters/Courier_L2.glb", model)
    source = assets / "跑步/Run.match.json"
    library = dict(version=1, model=runner.name, root="Base", bones=["Hips", "Ankle"], samples=[.15, .3],
                   clips=[dict(clip="Jog", velocity=[0, 6], playRate=1.25)])
    write(source, library)
    primary = assets / "All.match.json"
    doc = json.loads((SDK / "templates/motion/Courier.match.json").read_text())
    link = dict(name="跑步", source="跑步/Run.match.json", transfer=dict(bones={"FootL": "Ankle"}, ratio=.9))
    doc["libraries"] = [link]
    write(primary, doc)
    assert json.loads(run("preflight", root, "--json"))["ok"]
    assert "4 clips" in run("motion", model, "--check-match", primary)
    assert any(e["to"] == "assets/跑步/来源.glb" for e in check(root)["edges"])
    cfg = base / "pose.json"
    steps = [dict(library="跑步", dt=1/60, z=6, repeat=30)]
    write(cfg, dict(match=doc, libraries=[library], steps=steps))
    args = ["render", "--scene", model, "--motion-pose", cfg, "--headless", "--backend", "cpu", "--quality",
            "live", "--width", "120", "--height", "120", "-o", base / "shot.png"]
    run(*args, status=2)
    run(*args, "--match-source", model, status=2)
    run(*args, "--match-source", runner, "--match-source", runner, status=2)
    output = run(*args, "--match-source", runner)
    result = json.loads(next(row[13:] for row in output.splitlines() if row.startswith("Tenon pose | ")))
    assert result["clip"] == "Jog" and result["library"] == "跑步" and result["retargeted"]
    assert result["bakedClips"] == 1 and 0 < result["bakedBytes"] < 100000
    names = {n["name"] for n in result["nodes"]}
    assert "FootL" in names and "Ankle" not in names and abs(result["travel"][1]-3) < 1e-6
    for bad in [None, {}, {"face": False, "shapes": {}}, {"bones": {"FootL": "Missing"}},
                {"ratio": False}, {"bones": {"FootL": "Ankle", "Root": ""}}, {"weight": .4}]:
        write(primary, {**doc, "libraries": [{**link, "transfer": bad}]})
        check(root, False)
        run("motion", model, "--check-match", primary, status=2)
    write(primary, doc)
    run("assets", root, "--move", "assets/跑步/来源.glb", "assets/角色.glb")
    assert json.loads(source.read_text())["model"] == "../角色.glb"
    run("assets", root, "--move", "assets/All.match.json", "assets/跑步/All.match.json")
    linked = json.loads((source.parent / primary.name).read_text())["libraries"][0]
    assert linked == {**link, "source": source.name}
    check(root)
    bundle = base / "Walk.zip"
    run("assets", root, "--pack", "assets/跑步/All.match.json", "-o", bundle)
    with ZipFile(bundle) as pack:
        assert sum(file.endswith(".glb") for file in pack.namelist()) == 2
        assert sum(file.endswith(".match.json") for file in pack.namelist()) == 2
    dest = project(base / "Copy")
    run("assets", dest.parent, "--unpack", bundle, "--namespace", "Athletes")
    check(dest.parent)
    assert "2 libraries" in run("motion", next(dest.rglob(model.name)), "--check-match", next(dest.rglob(primary.name)))
    print("Retargeted search, preview, rejected maps, renamed assets and reimport OK")
