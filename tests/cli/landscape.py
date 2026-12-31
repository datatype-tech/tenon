"""Check the complete level → terrain → scatter dependency chain."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

from PIL import Image, ImageChops

app = Path(sys.argv[1]).resolve()
sdk = Path(__file__).resolve().parents[2]


def run(*args, status=0):
    p = subprocess.run([app, *map(str, args)], capture_output=True, text=True, timeout=75)
    assert p.returncode == status and "Traceback" not in p.stderr, (
        args, p.returncode, p.stderr[:480], p.stdout[-260:])
    return p.stdout


def view(level, dest):
    run("render", "--scene", level, "--quality", "photo", "--width", 160, "--height", 96,
        "--backend", "cpu", "--spp", 1, "-o", dest)
    with Image.open(dest) as image:
        return image.convert("RGB")


def strict(project, valid=True):
    return json.loads(run("assets", project, "--strict", "--json", status=0 if valid else 1))


def sample(asset, *args):
    return json.loads(run("terrain", asset, "--json", *args))


def coated(folder, terrain, level, data, before):
    """Color and material weights each change the traced island without moving collision geometry."""
    n = data["cells"]+1
    layer = dict(name="黄铜", color=[.65, .3, .09], roughness=.14, metallic=.96, mask=["ff"*n]*n)
    surface = {**data["surface"], "layers": [layer]}

    def draw(key):
        terrain.write_text(json.dumps({**data, "surface": surface}), encoding="utf-8")
        return view(level, folder / (key+".png"))

    metal = draw("metal")
    assert ImageChops.difference(before, metal).getbbox()
    baseline = sample(terrain)
    layer["metallic"] = .0
    matte = draw("ceramic")
    assert ImageChops.difference(metal, matte).getbbox()
    layer["roughness"] = .95
    assert ImageChops.difference(matte, draw("stone")).getbbox()
    layer["visible"] = False
    assert not ImageChops.difference(before, draw("invisible")).getbbox()
    assert sample(terrain)["instances"] == baseline["instances"]
    layer["opacity"] = -1
    terrain.write_text(json.dumps({**data, "surface": surface}), encoding="utf-8")
    run("terrain", terrain, "--json", status=2)


def verify_map(folder, project):
    assets = project / "assets"
    terrain = assets / "海岸.terrain.json"
    level = assets / "Stage.tnm"
    template = (sdk / "samples/levels/Beacon.tnm").read_text(encoding="utf-8")
    shutil.copyfile(sdk / "samples/library/landscape/Beacon.terrain.json", terrain)
    text = template.replace("level Beacon", "level Stage").replace("../library/landscape/Beacon.terrain.json",
                                                                   terrain.name)
    level.write_text(text, encoding="utf-8")
    result = sample(terrain, "--sample", -4, -4)
    assert result["cells"] == 128 and result["span"] == 48 and result["pages"] == 256
    assert result["sample"]["density"] == 0 and abs(result["sample"]["height"] - 2.62) < .01
    assert 170 < len(result["instances"]) <= result["requested"] and result["layers"][0] == "Pine"
    assert sample(terrain)["instances"] == result["instances"]
    for args in (["--sample", -25, 0], ["--sample", "x", 3], ["--sample", 1], ["--json", "--json"]):
        run("terrain", terrain, *args, status=2)
    before = view(level, folder / "before.png")
    data = json.loads(terrain.read_bytes())
    terrain.write_text(json.dumps({**data, "surface": {"ground": [1, 0, 0]}}))
    assert ImageChops.difference(before, view(level, folder / "red.png")).getbbox()
    coated(folder, terrain, level, data, before)
    terrain.write_text(json.dumps(data))
    assert any(e["field"] == "src" and e["to"].endswith(terrain.name) for e in strict(project)["edges"])
    (assets / "World").mkdir()
    path = "assets/World/Island.terrain.json"
    run("assets", project, "--move", "assets/" + terrain.name, path)
    assert "World/Island.terrain.json" in level.read_text()
    assert not ImageChops.difference(before, view(level, folder / "moved.png")).getbbox()
    return path


def models(folder, project, path):
    asset = project / path
    model = project / "assets/Scout.glb"
    shutil.copyfile(sdk / "samples/library/characters/Courier_L2.glb", model)
    doc = json.loads(asset.read_bytes())
    doc["scatter"] = [{"name": "Guide", "style": "model", "src": "../Scout.glb", "count": 2,
                       "low": 0.8, "seed": 54}]
    asset.write_text(json.dumps(doc))
    assert len(sample(asset)["instances"]) == 2
    assert path in json.loads(run("preflight", project, "--json"))["checked"]
    edges = strict(project)["edges"]
    assert any(e["field"] == "scatter" and e["to"] == "assets/Scout.glb" for e in edges)
    run("assets", project, "--move", "assets/Scout.glb", "assets/World/Hero.glb")
    assert json.loads(asset.read_bytes())["scatter"][0]["src"] == "Hero.glb"
    view(project / "assets/Stage.tnm", folder / "models.png")
    pack = folder / "Coast.zip"
    run("assets", project, "--pack", "assets/Stage.tnm", "-o", pack)
    with ZipFile(pack) as archive:
        for suffix in (".tnm", ".terrain.json", ".glb"):
            assert sum(p.endswith(suffix) for p in archive.namelist()) == 1
    dest = folder / "Destination"
    run("init", dest, "--template", "scene")
    run("assets", dest, "--unpack", pack, "--namespace", "Bay")
    terrain = next((dest / "assets").rglob("Island.terrain.json"))
    assert len(sample(terrain)["instances"]) == 2
    strict(dest)
    for name in ("../../Outside.glb", "../Absent.glb"):
        doc["scatter"][0].update(count=0, src=name)
        asset.write_text(json.dumps(doc))
        assert not json.loads(run("preflight", project, "--json", status=2))["ok"]
        assert strict(project, False)["issues"]
    asset.write_text('{"version":1,"cells":9}')
    assert strict(project, False)["issues"]


with tempfile.TemporaryDirectory(prefix="tenon-land-") as d:
    root = Path(d)
    game = root / "Game"
    run("init", game, "--template", "scene")
    models(root, game, verify_map(root, game))
    print("Terrain samples, palette, placements, validation, moves, level packing and import OK")
