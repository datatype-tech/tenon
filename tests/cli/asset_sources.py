"""Authoring archives carry a minimal, locally reproducible import graph."""
from hashlib import sha256
import json
import os
import shutil
import struct
from unittest.mock import patch
from zipfile import ZipFile

from common import EXE, ROOT, check
from assets import glb, mesh
from asset_packs import asset_packs, asset_zip, cli, contents, project


def write(root, rules):
    (root/"tenon.imports").write_text(json.dumps(dict(schema=1, rules=rules), ensure_ascii=False))


def local_rule(root):
    src = root / "sources"
    src.mkdir(exist_ok=True)
    shutil.copyfile(ROOT/"samples/meridian/assets/fern_02/opacity.png", src/"local.png")
    return dict(tool="mipmap", source="sources/local.png", output="assets/Local.tvt", space="linear")


def damaged(root, target, archive):
    index = asset_zip.INDEX
    with ZipFile(archive) as z:
        clean = {name:z.read(name) for name in z.namelist()}
    original = contents(target)
    for i in range(8):
        files = clean.copy()
        spec = json.loads(files.pop(index))
        rules = spec["rules"]
        if i == 0:
            rules[0]["tool"] = "execute"
        elif i == 1:
            rules[0]["source"] = "../other.png"
        elif i == 2:
            del rules[0]
        elif i == 3:
            rules[0]["extra"] = "invalid"
        elif i == 4:
            rules.append(rules[0])
        elif i == 5:
            files["sources/extra.png"] = files["sources/青苔.png"]
        elif i == 6:
            # A valid hash in the archive does not prove a generated file.
            files["assets/Gen/Leaves.tvt"] = files["assets/Gen/Leaves.tvt"] + b"\0"
        else:
            files["sources/main.bid"] = b"no code"
        changed = root/f"invalid-{i}.zip"
        with ZipFile(changed, "x") as z:
            for name, data in files.items():
                spec["files"][name] = dict(size=len(data), sha256=sha256(data).hexdigest())
                z.writestr(name, data)
            z.writestr(index, json.dumps(spec))
        cli(target, "--unpack", changed, fail=True)
        assert contents(target) == original


def transfer(root):
    first = project(root / "原工程")
    raw = first / "sources"
    extra = local_rule(first)
    model, binary = mesh()
    model['nodes'][0]['rotation'] = [2**-.5, 0, 0, 2**-.5]
    (raw/"Floor.glb").write_bytes(glb(model, binary))
    model["buffers"][0]["uri"] = "Floor.bin"
    (raw/"Floor.gltf").write_text(json.dumps(model))
    (raw/"Floor.bin").write_bytes(binary)
    (raw/"unused.glb").write_text("do not package")
    shutil.copyfile(raw/"local.png", raw/"青苔.png")
    rules = [
        dict(tool="cluster", source="assets/Gen/Floor.glb", output="assets/Gen/Floor.tvg", part=0),
        dict(tool="mipmap", source="sources/青苔.png", output="assets/Gen/Leaves.tvt", tiles=True),
        dict(tool="navmesh", source="sources/Floor.gltf", output="assets/Gen/Floor.tnav", space="xyz"),
        dict(tool="meshpack", source="sources/Floor.glb", output="assets/Gen/Floor.glb"),
    ]
    write(first, [extra, *rules])
    cli(first, "--rebuild", "--strict")
    roots = [r["output"] for r in rules[:3]]
    opts = [a for r in roots for a in ("--pack", r)]
    cooked, full = root/"art.zip", root/"source.zip"
    cli(first, *opts, "-o", cooked)
    with ZipFile(cooked) as z:
        old = json.loads(z.read(asset_zip.INDEX))
        assert old["version"] == 1 and "rules" not in old
        assert set(old["files"]) == set(roots)
    row = cli(first, *opts, "--with-sources", "-o", full)
    selected = {r["output"] for r in rules} | {r["source"] for r in rules} | {"sources/Floor.bin"}
    assert set(row["files"]) == selected
    assert row["rules"] == sorted(rules, key=lambda r:r["output"])
    again = root/"again.zip"
    cli(first, *opts, "--with-sources", "-o", again)
    assert again.read_bytes() == full.read_bytes()
    cli(first, "--with-sources", fail=True)
    cli(first, "--pack", "sources/青苔.png", "--with-sources", "-o", root/"private.zip", fail=True)
    (raw/"青苔.png").write_bytes(b"changed")
    cli(first, *opts, "--with-sources", "-o", root/"stale.zip", fail=True)

    dest = project(root / "接收项目")
    keep = local_rule(dest)
    write(dest, [keep])
    cli(dest, "--rebuild", "--strict")
    existing = contents(dest)
    damaged(root, dest, full)
    check_only = cli(dest, "--unpack", full, "--dry-run")
    assert check_only["update"] == ["tenon.imports", "tenon.imports.lock"]
    assert len(check_only["rules"]) == 4 and existing == contents(dest)
    replace = os.replace

    def interrupt(a, b):
        if b == dest / "tenon.imports.lock":
            raise OSError("Disk full")
        return replace(a, b)

    with patch.object(os, "replace", interrupt):
        try:
            asset_packs.install(EXE, dest, full, False, check_only["revision"])
            raise AssertionError("Expected a write failure")
        except OSError:
            pass
    assert contents(dest) == existing
    data = cli(dest, "--unpack", full)
    assert set(data["add"]) == selected
    merged = json.loads((dest/"tenon.imports").read_bytes())
    assert merged["rules"] == [keep, *row["rules"]]
    snapshot = contents(dest)
    repeat = cli(dest, "--unpack", full)
    assert repeat["add"] == repeat["update"] == [] and set(repeat["reuse"]) == selected
    cli(dest, "--rebuild", "--strict")
    assert snapshot == contents(dest)
    graph = cli(dest, "--why", "sources/Floor.glb", "--strict")
    assert any(edge["from"] == roots[0] for edge in graph["why"])
    changed = bytearray(binary)
    struct.pack_into("<f", changed, 0, -.4)
    (dest/"sources/Floor.bin").write_bytes(changed)
    cli(dest, "--rebuild", "--strict")
    for r in [keep, *rules]:
        file = dest / r["output"]
        assert (file.read_bytes() != snapshot[file.relative_to(dest)]) == (r["tool"] == "navmesh")
    (dest/"sources/Floor.bin").write_bytes(binary)
    cli(dest, "--rebuild", "--strict")
    rules[1]["space"] = "linear"
    write(dest, [keep, *rules])
    conflict = contents(dest)
    cli(dest, "--unpack", full, fail=True)
    assert conflict == contents(dest)
    existing = project(root/"Unmanaged")
    file = existing / roots[0]
    file.parent.mkdir(parents=True)
    file.write_bytes((first/roots[0]).read_bytes())
    original = contents(existing)
    cli(existing, "--unpack", full, fail=True)
    assert contents(existing) == original


check({"asset_sources": transfer})
