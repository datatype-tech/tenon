"""Update a three-level assembly with overrides in two different merge layers."""
import json
import shutil
import subprocess
import sys

from common import EXE, ROOT, check, run
sys.path.insert(0, str(ROOT / "editor"))
from workspace import Workspace
from library.assembly import depth


def submit(ws, *patches, action="apply"):
    return ws.update({"action": action, "revision": ws.revision, "changes": list(patches)})


def reject(ws, item, message):
    before = (ws.revision, ws.cursor, ws.view)
    try:
        submit(ws, item, action="publish")
        raise AssertionError("unexpected publication")
    except ValueError as error:
        assert message in str(error), (message, error)
    assert before == (ws.revision, ws.cursor, ws.view)


def place(ws, parent, name, key, version):
    submit(ws, dict(op="instantiate", prefab=key, name=name, version=version, entity=parent))


def set_fields(ws, name, **fields):
    submit(ws, dict(op="set", entity=name, fields=fields))


def assembly(root):
    def workspace(name, text):
        level = root / "assets" / (name + ".tnm")
        level.parent.mkdir(parents=True, exist_ok=True)
        level.write_bytes(("level " + level.stem + " {\n" + text + "\n    entity Ground { type=plane; }\n}\n").replace("\n", "\r\n").encode())
        return Workspace(EXE, level, 160, 90)

    def version(key):
        return view.library.load(key)[1]

    def publish(ws, key, name, old=""):
        submit(ws, dict(entity=name, prefab=key, version=old), action="publish")
        return version(key)

    def refresh(key):
        return dict(op="sync_children", prefab=key, version=version(key),
                    versions={k:version(k) for k in ("Rack", "Lamp", "Wall")})

    def graph(code=0):
        cmd = [EXE, "assets", root, "--strict", "--json", "--why", "prefabs/Lamp.tnpf"]
        result = subprocess.run(cmd, text=True, capture_output=True, timeout=45)
        assert result.returncode == code, (result.returncode, result.stderr, result.stdout[-800:])
        return json.loads(result.stdout)

    def source():
        s = view.history[view.cursor]
        assert s.count(b"\r\n") == s.count(b"\n")
        return s.decode()

    (root / "bid.mod").touch()
    (root / "main.bid").touch()
    (root / "assets").mkdir()
    shutil.copy(ROOT / "samples/meridian/assets/fern_02/opacity.png", root / "assets/leaf.png")
    author = workspace("Leaf", '''    entity Rig { type=group; pos=0,0,0;
        entity Brass { type=material; albedo_map="leaf.png"; roughness=0.2; }
        entity Pin { type=box; material=Brass; parentRef="$Brass"; label="测试"; size=1,1,1; }
    }''')
    shelf = workspace("kit/A", "    entity Case { type=group; }")
    wall = workspace("kit/north/B", "    entity Stand { type=group; }")
    view = workspace("Gallery", "    entity Room { type=group; }")
    v1 = publish(author, "Lamp", "Rig")
    place(shelf, "Case", "Left", "Lamp", v1)
    set_fields(shelf, "Left", pos=[-2,0,0])
    set_fields(shelf, "Left__Pin", size=[1,2,1])
    place(shelf, "Case", "Right", "Lamp", v1)
    rack = publish(shelf, "Rack", "Case")
    assert view.library.load("Rack")[0]["schema"] == 2
    place(wall, "Stand", "Row", "Rack", rack)
    assert b'"../../leaf.png"' in wall.history[wall.cursor]
    outer = publish(wall, "Wall", "Stand")
    place(view, "Room", "Entry", "Wall", outer)
    assert source().count("# @tenon-prefab") == 1
    assert 'material=Entry__Row__Left__Brass;' in source()
    assert 'parentRef="$Entry__Row__Left__Brass"' in source()
    assert source().count('albedo_map="leaf.png"') == 2
    set_fields(view, "Entry__Row__Left__Pin", size=[1,3,1])
    set_fields(view, "Entry", pos=[0,0,1])
    reject(view, dict(prefab="Lamp", version=v1, entity="Room"), "循环引用")
    assert version("Lamp") == v1
    submit(view, action="save")
    old = source()
    links = {edge["from"] for edge in graph()["why"]}
    assert {"prefabs/Rack.tnpf", "prefabs/Wall.tnpf", "assets/Gallery.tnm"} <= links
    # A manually edited file still gets diagnosed even if the normal publish guard was bypassed.
    file = root / "prefabs/Rack.tnpf"
    original = file.read_bytes()
    file.write_bytes(original.replace(b"@tenon-prefab Lamp ", b"@tenon-prefab Wall "))
    assert any("循环引用" in issue["detail"] for issue in graph(1)["issues"])
    file.write_bytes(original)
    stale = refresh("Rack")
    set_fields(author, "Brass", roughness=0.83)
    set_fields(author, "Rig", pos=[2,0,0])
    v2 = publish(author, "Lamp", "Rig", v1)
    reject(view, stale, "版本已改变")
    # Missing origins don't affect merged paths or operation from another level.
    shelf.level.unlink()
    wall.level.unlink()
    rows = {r["name"]:r for r in view.library.catalog(old.encode())["items"]}
    assert rows["Rack"]["outdated"] == ["Lamp"] and rows["Rack"]["children"] == ["Lamp"] * 2
    assert any(i["level"] == "warning" for i in graph()["issues"])
    submit(view, refresh("Rack"), action="publish")
    assert version("Rack") != rack and version("Wall") == outer and source() == old
    submit(view, refresh("Wall"), action="publish")
    assert version("Wall") != outer and source() == old
    submit(view, dict(op="sync_all", versions={"Wall":version("Wall")}))
    merged = source()
    assert merged.count("roughness=0.83;") == 2 and "size=[1,3,1]" in merged
    assert "pos=[-2,0,0]" in merged and "pos=[2,0,0]" in merged and "pos=[0,0,1]" in merged
    assert merged.count('albedo_map="leaf.png"') == 2
    submit(view, action="undo")
    assert source() == old
    submit(view, action="redo")
    submit(view, dict(op="unpack", entity="Entry"))
    assert source().count("# @tenon-prefab Rack ") == 1
    submit(view, dict(op="unpack", entity="Entry__Row"))
    assert source().count("# @tenon-prefab Lamp ") == 2
    row = view.library.catalog(source().encode())["links"][0]
    assert row["overrides"] == ["Entry__Row__Left.pos", "Entry__Row__Left__Pin.size"], row
    submit(author, {"op":"remove", "entity":"Pin"})
    publish(author, "Lamp", "Rig", v2)
    previous = version("Rack")
    reject(view, refresh("Rack"), "删除")
    assert previous == version("Rack")
    (root / "prefabs/.history" / (v2+".tnpf")).write_bytes(b"{}")
    assert any("合并基准" in i["detail"] for i in graph(1)["issues"])
    shutil.rmtree(root / "prefabs")
    run("--scene", view.level, "--width", 192, "--height", 108, "--quality", "live", "-o", root / "out.png")
    assert depth(1, lambda n: [n+1] if n<16 else []) == 16
    try:
        depth(1, lambda n: [n+1] if n<17 else [])
        raise AssertionError("unbounded nesting")
    except ValueError:
        pass


check({"assembly":assembly})
