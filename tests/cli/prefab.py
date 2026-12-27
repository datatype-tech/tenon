"""Author and update a linked subtree with the actual CLI parser and renderer."""
import json
import shutil
import subprocess
import sys

from common import EXE, ROOT, check, run
sys.path.insert(0, str(ROOT / "editor"))
from workspace import Workspace  # noqa: E402

SOURCE = """level Origin {
    # 分组前有中文 🛶
    entity Rig { type=group; pos=1,0,0; label="a // b";
        entity # this comment belongs to a declaration
            Brass { type=material; color=0.4,0.6,0.8; roughness=0.2; }
        entity Pin { type=box; material=Brass; parentRef="$Brass"; label="测试"; }
    }
    entity Dome { type=sky; environment="Sky.hdr"; }
}
""".replace("\n", "\r\n").encode()


def rejects(f):
    try:
        f()
    except ValueError:
        return
    raise AssertionError("edit should be rejected")


def submit(ws, *changes, action="apply"):
    return ws.update({"action": action, "changes": list(changes), "revision": ws.revision})


def library(ws):
    return ws.library.catalog(ws.history[ws.cursor])


def prefab(root):
    (root / "bid.mod").touch()
    assets = root / "assets"
    (assets / "maps").mkdir(parents=True)
    origin, level = assets / "Origin.tnm", assets / "maps" / "Gallery.tnm"
    shutil.copyfile(ROOT / "samples/meridian/assets/forest_slope.hdr", assets / "Sky.hdr")
    origin.write_bytes(SOURCE)
    level.write_bytes(b"level Gallery {\r\n    entity Base { type=plane; }\r\n    entity Rack { type=group; }\r\n}\r\n")
    spec = json.loads(subprocess.check_output([EXE, "edit", origin, "--outline"]))
    assert [n["name"] for n in spec] == ["Game", "Rig", "Brass", "Pin", "Dome"]
    for n in spec[1:]:
        assert SOURCE.decode()[n["identifier"]:].startswith(n["name"])
        assert n["values"].keys() == n["spans"].keys()
    author, viewer = (Workspace(EXE, path, 160, 90) for path in [origin, level])
    item = {"entity": "Rig", "prefab": "Lamp"}
    folder = root / "prefabs"
    for bad in ("../escape", ".", "灯", ["a"]):
        rejects(lambda: submit(author, dict(item, prefab=bad), action="publish"))
    folder.symlink_to(assets, target_is_directory=True)
    rejects(lambda: submit(author, item, action="publish"))
    folder.unlink()
    submit(author, item, action="publish")
    rejects(lambda: submit(author, item, action="publish"))
    assert origin.read_bytes() == SOURCE and not author.state()["dirty"]
    first = library(viewer)["items"][0]["version"]
    spawn = dict(item, op="instantiate", name="Light", entity="Rack", version=first)
    submit(viewer, spawn)
    raw = viewer.history[viewer.cursor]
    assert b"material=Light__Brass;" in raw and b'parentRef="$Light__Brass";' in raw
    assert "测试" in raw.decode() and raw.count(b"\n") == raw.count(b"\r\n")
    assert b"Light" not in level.read_bytes()
    rejects(lambda: submit(viewer, spawn))
    rejects(lambda: submit(viewer, dict(spawn, entity="Light", name="Again")))
    rejects(lambda: submit(viewer, dict(item, entity="Light", prefab="Copy"), action="publish"))
    submit(viewer, dict(spawn, entity="Game", name="Other"),
           {"entity": "Light", "op": "set", "fields": {"pos": [2, 0, 1]}},
           {"entity": "Light__Pin", "op": "set", "fields": {"size": [2, 2, 2]}})
    assert library(viewer)["links"][0]["overrides"] == ["Light.pos", "Light__Pin.size"]
    submit(viewer, action="save")
    changed = {"op": "set", "entity": "Brass", "fields": {"roughness": 0.67}}
    submit(author, changed)
    submit(author, dict(item, version=first), action="publish")
    rejects(lambda: submit(author, dict(item, version=first), action="publish"))
    original = level.read_bytes()
    viewer = Workspace(EXE, level, 160, 90)
    second = library(viewer)["items"][0]["version"]
    assert first != second
    sync = {"op": "sync_all", "versions": {"Lamp": second}}
    rejects(lambda: submit(viewer, dict(spawn, name="Bad")))
    submit(viewer, sync)
    text = viewer.history[viewer.cursor]
    assert text.count(b"roughness=0.67;") == 2 and b"pos=[2,0,1]" in text and b"size=[2,2,2]" in text
    assert text.count(b"\n") == text.count(b"\r\n")
    submit(viewer, action="undo")
    assert viewer.history[viewer.cursor] == original
    submit(viewer, action="redo")
    submit(viewer, {"op": "remove", "entity": "Light__Pin"})
    assert "error" in library(viewer)["links"][0]
    submit(author, dict(changed, fields={"roughness": 0.42}))
    submit(author, dict(item, version=second), action="publish")
    third = library(viewer)["items"][0]["version"]
    before = viewer.view
    rejects(lambda: submit(viewer, dict(sync, versions={"Lamp": third})))
    assert before == viewer.view and original == level.read_bytes()
    submit(viewer, {"op": "revert", "entity": "Light", "version": third})
    assert library(viewer)["links"][0]["overrides"] == []
    submit(viewer, {"op": "detach", "entity": "Light"})
    assert [n["entity"] for n in library(viewer)["links"]] == ["Other"]
    submit(author, {"prefab": "Sky", "entity": "Dome"}, action="publish")
    sky = library(viewer)["items"][1]
    submit(viewer, dict(spawn, entity="Game", prefab="Sky", version=sky["version"], name="Air"))
    submit(viewer, action="save")
    assert b'environment="../Sky.hdr"' in level.read_bytes()
    # Runtime scenes have no dependency on the authoring folder.
    shutil.rmtree(folder)
    run("--scene", level, "--width", 160, "--height", 90, "--quality", "live", "-o", root / "out.png")
    assert all("error" in link for link in library(viewer)["links"])


check({"prefab": prefab})
