"""Compile overlapping tiles, track transitive references and exercise both activation paths."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def project(root):
    assets = root / "assets"
    section = assets / "units"
    section.mkdir(parents=True)
    (root / "tenon.assets").write_text("# All models come from the project\n")
    (root / "tenon.stream").write_text("world assets/Street.tnw\n")
    shutil.copy(ROOT / "samples/library/props/Crate_L2.glb", section / "crate.glb")
    shutil.copy(ROOT / "samples/meridian/assets/fern_02/opacity.png", section / "map.png")
    (assets / "Base.tnm").write_text("""level Base {
    entity Eye { type=camera; pos=0,2,10; target=0,1,0; fov=50; }
    entity Sun { type=sun; direction=1,-1,-1; intensity=3; }
    entity Fixed { type=group; }
}""")
    (section / "Tile.tnm").write_text("""level Tile {
    entity Brass { type=material; color=0.8,0.6,0.3; metallic=0.9; albedo_map="map.png"; }
    entity Post { pos=1,2,0;
        entity Lamp { type=sphere; material=Brass; pos=0,0.5,0; anchor=$Post; }
    }
    entity Box { type=model; src="crate.glb"; }
    entity Road { type=box; pos=0,-0.1,0; size=10,0.2,5; }
}""")
    tiles = [dict(name=key, level="units/Tile.tnm", pos=[x, 0, 0], radius=2)
             for key, x in zip(["Left", "Middle", "Right"], [-5, 5, 15])]
    regions = [dict(name=k, level="Base.tnm", x=x, radius=5.5) for k, x in [("West", 0), ("East", 10)]]
    return dict(version=1, budget_kib=256, blocks=1, prepare=1, margin=1, regions=regions, tiles=tiles)


def main(root):
    cli, bid, lib = sys.argv[1:]
    (root / "bid.mod").touch()
    (root / "main.bid").touch()
    data = project(root)
    spec, output = root / "assets/Street.json", root / "assets/Street.tnw"

    def bake(doc, fail=""):
        spec.write_text(json.dumps(doc))
        p = subprocess.run([cli, "assets", root, "--world", spec, "-o", output],
                           text=True, capture_output=True, timeout=20)
        if fail:
            assert p.returncode and fail in p.stderr+p.stdout, (p.stderr, p.stdout)
            return
        assert not p.returncode, p.stderr
        return json.loads(output.read_bytes())

    tiles = data["tiles"]
    (root / "assets/units/Far.tnm").write_text("level Far { entity Cap { type=box; } }")
    proxy = dict(tiles[0], far="units/Far.tnm", far_radius=35)
    for bad, detail in [(dict(proxy, far_radius=2), "far radius"), (dict(proxy, far=None), "level"),
                        (dict(proxy, far="../Far.tnm"), "level"), (dict(proxy, far_radius=False), "far radius"),
                        (dict(proxy, far="units/Absent.tnm", far_radius=3), "Absent.tnm"),
                        (dict(proxy, pos=[30, 0, 0], level="No.tnm"), "No.tnm")]:
        bake(dict(data, tiles=[bad]), detail)
    near, far = bake(dict(data, tiles=[proxy]))["regions"]
    assert near["layers"] == [dict(name="Left", level="units/Tile.tnm", pos=[-5, 0, 0])]
    assert far["layers"] == [dict(near["layers"][0], level="units/Far.tnm")]
    assert near["files"] and far["files"] == []
    assert not {"far", "far_radius"}.intersection(far["layers"][0])
    # Exactly on the outer edge is included. A shorter radius leaves no layer.
    for radius, has_layer in [(8.5, True), (8.49, False)]:
        east = bake(dict(data, tiles=[dict(proxy, far_radius=radius)]))["regions"][1]
        assert bool(east.get("layers")) == has_layer
    bake(dict(data, margin=-1), "margin")
    bake(dict(data, tiles=tiles+tiles), "duplicate")
    bake(dict(data, tiles=[dict(tiles[0], name="Game")]), "name")
    bake(dict(data, tiles=[dict(tiles[0], pos=[1, 2])]), "position")
    bake(dict(data, tiles=[dict(tiles[0], level="../Bad.tnm")]), "level")
    bake(dict(data, tiles=[dict(tiles[0], pos=[400, 0, 0])]), "outside")
    bake(dict(data, budget_kib=64), "KiB")
    bake(dict(data, tiles=[dict(tiles[0], name="Fixed")]), "Duplicate entity")
    bake(dict(data, tiles=[dict(tiles[0], level="Base.tnm")]), "camera")
    built = bake(data)
    assert not {"tiles", "margin"}.intersection(built)
    a, b = built["regions"]
    assert [row["name"] for row in a["layers"]] == ["Left", "Middle"]
    assert a["layers"][1] == b["layers"][0]
    assert a["files"] == b["files"] == ["units/crate.glb", "units/map.png"]
    p = subprocess.run([cli, "assets", root, "--strict", "--json"], check=True, capture_output=True)
    refs = [e for e in json.loads(p.stdout)["edges"] if e["to"] == "assets/units/Tile.tnm" and e["from"].endswith(".tnw")]
    assert len(refs) == 4
    tiles[0].update(far=proxy["far"], far_radius=3)
    assert built == bake(data)
    subprocess.run([cli, "assets", root, "--move", "assets/units", "assets/street/街灯"], check=True)
    built = json.loads(output.read_bytes())
    assert json.loads(spec.read_bytes())["tiles"][0]["far"] == "street/街灯/Far.tnm"
    assert all(t["level"] == "street/街灯/Tile.tnm" for t in json.loads(spec.read_bytes())["tiles"])
    assert built == bake(json.loads(spec.read_bytes()))
    if (shutil.which(os.environ.get("CHROME", "google-chrome")) and shutil.which("node") and subprocess.run(
            ["node", "-e", "process.exit(typeof WebSocket==='function'?0:1)"]).returncode == 0):
        report = root / "Street.html"
        subprocess.run([cli, "assets", root, "--strict", "-o", report], check=True, timeout=30)
        subprocess.run(["node", Path(__file__).with_suffix(".mjs"), report], check=True, timeout=60)
    sync = output.with_name("Sync.tnw")
    a, b = built["regions"]
    more = [dict(a, name="Camera", layers=[dict(name="Other", level="Base.tnm")]),
            dict(a, name="Clash", layers=[dict(name="Fixed", level="Base.tnm")])]
    sync.write_text(json.dumps(dict(built, prepare=0, regions=built["regions"]+more)))
    bad = []
    layer = b["layers"][0]
    for layers in [False, [1], [layer, layer], [dict(layer, name="a__b")], [dict(layer, pos=[0, False, 4])],
                   [dict(layer, level="../Bad.tnm")], [dict(layer, level="X.txt")], [dict(layer, name="9West")]]:
        path = output.with_name(f"Bad{len(bad)}.tnw")
        path.write_text(json.dumps(dict(built, regions=[dict(built["regions"][0], layers=layers)])))
        bad.append(path)
    subprocess.run([bid, "run", "-O2", "--root", ROOT, "--link", lib, ROOT / "tests/bid/layers.bid",
                    "--", output, sync, *bad], check=True, timeout=120)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-layers-") as folder:
        main(Path(folder))
