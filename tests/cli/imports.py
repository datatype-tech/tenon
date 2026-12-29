"""Incremental, dependency-aware native imports and failures before/during commit."""
from hashlib import sha256
import json
import math
import os
import shutil
import struct
import subprocess
import sys
from unittest.mock import patch

from common import EXE, ROOT, check
from assets import glb, mesh
sys.path.insert(0, str(ROOT / "editor"))
from library.reimport import prepare


def run(*args, code=0):
    p = subprocess.run([EXE, *args], timeout=120, capture_output=True, text=True)
    assert p.returncode == code, (p.returncode, args, p.stdout[-1500:], p.stderr)
    return p.stdout


def state(file):
    s = file.stat()
    return s.st_ino, s.st_mtime_ns, sha256(file.read_bytes()).digest()


def imports(tmp):
    root = tmp / "Project 空格"
    run("init", root)
    src, spec, receipt = root / "sources", root / "tenon.imports", root / "tenon.imports.lock"
    src.mkdir()
    model, raw = mesh()
    model["nodes"][0]["rotation"] = [math.sqrt(.5), 0, 0, math.sqrt(.5)]
    (src / "Floor.glb").write_bytes(glb(model, raw))
    model["buffers"][0]["uri"] = "Floor.bin"
    (src / "Floor.gltf").write_text(json.dumps(model))
    binary = src / "Floor.bin"
    binary.write_bytes(raw)
    image = src / "叶片.png"
    shutil.copyfile(ROOT / "samples/meridian/assets/fern_02/opacity.png", image)
    rules = [
        dict(tool="cluster", source="assets/gen/Floor.glb", output="assets/gen/Floor.tvg", part=0),
        dict(tool="mipmap", source="sources/叶片.png", output="assets/gen/Leaf.tvt"),
        dict(tool="meshpack", source="sources/Floor.glb", output="assets/gen/Floor.glb"),
        dict(tool="navmesh", source="sources/Floor.gltf", output="assets/gen/Floor.tnav")]
    outputs = [root / item["output"] for item in rules]
    tvg, tvt, packed, nav = outputs

    def save(items=rules):
        spec.write_text(json.dumps({"schema":1, "rules":items}, ensure_ascii=False))

    def snapshot():
        return [state(p) for p in [*outputs, receipt]]

    def rebuild(code=0):
        return run("assets", root, "--rebuild", "--strict", code=code)

    save()
    graph = json.loads(run("assets", root, "--json", "--strict", code=1))
    assert sum("import" in n for n in graph["nodes"]) == 4
    run("check", root, code=2)
    assert not receipt.exists() and not tvt.exists()
    assert "4 updated" in rebuild()
    run("check", root)
    assert tvt.read_bytes()[:4] == b"TVT1" and packed.read_bytes()[:4] == b"glTF"
    assert len(json.loads(nav.read_bytes())["faces"]) == 2 and tvg.stat().st_size
    prior = snapshot()
    assert "0 updated" in rebuild() and snapshot() == prior
    valid = json.loads(run("assets", root, "--why", "sources/Floor.glb", "--json", "--strict"))
    assert any(e["from"] == "assets/gen/Floor.tvg" for e in valid["why"])
    html = tmp / "imports.html"
    run("assets", root, "-o", html)
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        subprocess.run(["node", __file__.replace(".py", ".mjs"), html], check=True, timeout=60)

    rules[3]["space"] = "xyz"
    rules[3]["part"] = 0
    save()
    assert "1 updated" in rebuild()
    assert prior[:3] == snapshot()[:3] and json.loads(nav.read_bytes())["version"] == 2
    prior = snapshot()
    rules[1]["space"] = "linear"
    save()
    run("check", root, code=2)
    assert prior == snapshot() and "1 updated" in run("build", root)
    assert [i for i, pair in enumerate(zip(prior, snapshot())) if pair[0] != pair[1]] == [1,4]
    prior = snapshot()
    data = bytearray(raw)
    struct.pack_into("<f", data, 0, -0.4)
    old = binary.stat()
    binary.write_bytes(data)
    os.utime(binary, ns=(old.st_atime_ns, old.st_mtime_ns))
    assert "1 updated" in rebuild()
    assert prior[:3] == snapshot()[:3] and prior[3] != state(nav)

    prior = snapshot()
    rules[1]["space"] = "srgb"
    save()
    binary.write_bytes(b"broken")
    rebuild(1)
    assert prior == snapshot() and not list(root.glob(".tenon-import-*"))
    binary.write_bytes(raw)

    # Simulate a file-system error after the first successful atomic replace.
    replace = os.replace
    def fail_second(source, target):
        if target == nav:
            raise OSError("disk full")
        replace(source, target)
    with patch("library.reimport.os.replace", side_effect=fail_second):
        try:
            prepare(root, EXE)
            raise AssertionError("unreachable")
        except OSError as error:
            assert "disk full" in str(error)
    assert prior == snapshot()
    assert "2 updated" in rebuild()
    receipt.unlink()
    assert "0 updated" in rebuild() and receipt.is_file()

    prior = snapshot()
    for bad in (dict(rules[1], source="../x.png"), dict(rules[1], output="game.bid"),
                dict(rules[1], arguments=["--flag"]), dict(rules[1], tool="extra"), dict(rules[1]),
                dict(rules[2], source="assets/cycle.glb", output="assets/cycle.glb")):
        save([*rules, bad])
        rebuild(1)
        assert snapshot() == prior
    save()
    with packed.open("ab") as f:
        f.write(b"user data")
    protected = snapshot()
    rebuild(1)
    run("build", root, code=2)
    assert protected == snapshot()
    packed.unlink()
    packed.symlink_to(src / "Floor.glb")
    rebuild(1)
    packed.unlink()
    assert "1 updated" in rebuild()
    moved = root.rename(tmp / "移动到新路径")
    assert "0 updated" in run("assets", moved, "--rebuild", "--strict")
    run("check", moved)
    collision(tmp)


def collision(tmp):
    root = tmp / "Studio"
    run("init", root, "--template", "scene")
    items, lock = root / "tenon.imports", root / "tenon.imports.lock"
    source, target = "assets/Stage.tnm", "assets/gen/Stage.tnav"
    stage, nav = root / source, root / target
    recipe = dict(tool="navmesh", source=source, output=target, floor="Floor", height=1.8, cell=.25, radius=.3)

    def rebuild(code=0, **changes):
        items.write_text(json.dumps({"schema": 1, "rules": [{**recipe, **changes}]}))
        return run("assets", root, "--rebuild", "--strict", code=code)

    assert "1 updated" in rebuild()
    doc = json.loads(nav.read_bytes())
    assert doc["version"] == 2 and len(doc["faces"]) == 290
    first = state(nav)
    assert "0 updated" in rebuild() and state(nav) == first
    why = json.loads(run("assets", root, "--why", source, "--json", "--strict"))
    assert any(e["from"] == target for e in why["why"])
    assert "1 updated" in rebuild(space="xz", radius=.4) and json.loads(nav.read_bytes())["version"] == 1
    stage.write_text(stage.read_text().replace("entity Amber {", "entity Amber { collider=box; collider_offset=3,0,0;"))
    assert "1 updated" in rebuild(space="xz", radius=.4)
    prior = state(nav), state(lock)
    for bad in (dict(part=0), dict(floor="Missing"), dict(floor=""), dict(radius=-1), dict(height=0),
                dict(cell=.001), dict(cell=False), dict(source="sources/Floor.gltf"), dict(space="X")):
        rebuild(1, **bad)
        assert prior == (state(nav), state(lock))
    nav.write_bytes(nav.read_bytes() + b"\n")
    changed = state(nav)
    rebuild(1)
    assert (changed, prior[1]) == (state(nav), state(lock))


check({"imports":imports, "collision":collision})
