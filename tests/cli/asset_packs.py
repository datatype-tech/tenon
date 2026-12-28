"""Round-trip authoring assets, historic prefab bases and selective stream manifests."""
from hashlib import sha256
import json
import os
import subprocess
import sys
from unittest.mock import patch
from zipfile import ZipFile, ZipInfo

from common import EXE, check, ROOT
sys.path.insert(0, str(ROOT / "editor"))
from library import asset_packs, asset_zip  # noqa: E402


def cli(root, *args, fail=False):
    result = subprocess.run([EXE, "assets", root, "--json", *args], text=True, capture_output=True, timeout=45)
    assert (result.returncode != 0) == fail and "Traceback" not in result.stderr, (result.args, result.stderr)
    return result.stderr if fail else json.loads(result.stdout)


def contents(path):
    return {f.relative_to(path): f.read_bytes() for f in path.rglob("*") if f.is_file()}


def project(root):
    root.mkdir()
    (root / "main.bid").touch()
    (root / "bid.mod").touch()
    return root


def prefab(root):
    home = root / "prefabs"
    history = home / ".history"
    history.mkdir(parents=True)

    def item(name, entity, old=False):
        data = json.dumps(dict(schema=1 + ("@tenon-prefab" in entity), entity=entity, origin="kit/Old.tnm")).encode()
        digest = sha256(data).hexdigest()
        path = history / (digest + ".tnpf") if old else home / (name + ".tnpf")
        path.write_bytes(data)
        return digest

    lamp = item("Lamp", 'entity Lamp { type=material; albedo_map="../retired.png"; }', True)
    item("Lamp", "entity Lamp { type=material; }")
    rack = item("Rack", "entity Rack {\n    entity Old {\n        # @tenon-prefab Lamp " + lamp +
                "\n        type=material;\n    }\n}", True)
    item("Rack", "entity Rack { type=group; }")
    (root / "assets/retired.png").touch()
    (root / "assets/Gallery.tnm").write_text("level Gallery {\n    entity Coat {\n        # @tenon-prefab Rack " +
                                             rack + "\n        type=group;\n    }\n}\n")
    return {"prefabs/.history/" + key + ".tnpf" for key in (lamp, rack)}


def damaged(root, archive, target):
    with ZipFile(archive) as z:
        members = {n:z.read(n) for n in z.namelist()}
    index = asset_zip.INDEX
    stale = json.loads(members[index])
    stale["stream"].append("world main.bid")
    spare = json.loads(members[index])
    spare["files"]["assets/bonus.png"] = dict(size=0, sha256=sha256(b"").hexdigest())
    symlink = ZipInfo("assets/link.png")
    symlink.external_attr = 0o120777 << 16
    before = contents(target)
    for i, entries in enumerate(({"../x.png":b""}, {"assets/../y.png":b""}, {"assets/q.bid":b""},
                                 {"assets/CON.txt":b""}, {symlink:b"assets/retired.png"},
                                 {"assets/retired.png":b"substitution"}, {"assets/RETIRED.png":b""},
                                 {index:json.dumps(stale)}, {"assets/bonus.png":b"", index:json.dumps(spare)})):
        path = root / ("broken-" + str(i) + ".zip")
        with ZipFile(path, "x") as z:
            for n, payload in {**members, **entries}.items():
                z.writestr(n, payload)
        cli(target, "--unpack", path, fail=True)
        assert contents(target) == before and not (root / "x.png").exists()


def round_trip(root):
    source, target = project(root / "Pack"), project(root / "Destination")
    art = source / "assets"
    (art / "kit").mkdir(parents=True)
    (art / "kit/a b.png").write_bytes(b"tex")
    (art / "kit/x.bin").write_bytes(b"buffer")
    (art / "kit/model.gltf").write_text(json.dumps(dict(images=[dict(uri="a%20b.png")], buffers=[dict(uri="x.bin")])))
    (art / "Near.tnm").write_text('level Near { entity Art { type=model; src="kit/model.gltf"; } }')
    (art / "Far.tnm").write_text('level Far { entity Box { type=model; src="builtin:Crate"; lod=2; } }')
    (art / "Main.tnm").write_text("level Main { entity Root { type=group; } }")
    (art / "LICENSE.txt").write_text("License")
    (art / "ignored.png").touch()
    (art / "private.bid").touch()
    layout = dict(version=1, regions=[dict(name="West", radius=1, level="Main.tnm")],
                  tiles=[dict(name="Decor", level="Near.tnm", pos=[0,0,0], radius=2, far="Far.tnm", far_radius=4)])
    (art / "Layout.json").write_text(json.dumps(layout))
    subprocess.run([EXE, "assets", source, "--world", art / "Layout.json", "-o", art / "Hall.tnw"], check=True)
    (source / "tenon.stream").write_text("world assets/Hall.tnw\nassets/Other.tvt\n")
    history = prefab(source)
    archive = root / "馆藏.zip"
    roots = ["assets/" + f for f in ("Layout.json", "Hall.tnw", "Gallery.tnm", "LICENSE.txt")]
    args = [item for name in roots for item in ("--pack", name)]
    result = cli(source, *args, "-o", archive)
    expected = history | set(roots) | {"assets/Main.tnm", "assets/Near.tnm", "assets/Far.tnm",
                "assets/kit/model.gltf", "assets/kit/a b.png", "assets/kit/x.bin",
                "assets/retired.png", "prefabs/Lamp.tnpf", "prefabs/Rack.tnpf"}
    assert set(result["files"]) == expected, result
    assert result["sdk"] == ["library/props/Crate_L2.glb"] and result["stream"] == ["world assets/Hall.tnw"]
    cli(source, *args, "-o", archive, fail=True)
    cli(source, *args, "-o", art / "Self.zip", fail=True)
    cli(source, "--pack", "assets/private.bid", "-o", root / "script.zip", fail=True)
    assert not (root / "script.zip").exists()
    manifests = [target / p for p in ("tenon.assets", "tenon.stream")]
    for path in manifests:
        path.write_bytes(b"# Keep me")
    original = contents(target)
    damaged(root, archive, target)
    preview = cli(target, "--unpack", archive, "--dry-run")
    assert preview["add"] == sorted(expected) and preview["update"] == [f.name for f in manifests]
    assert not (target / "assets").exists() and contents(target) == original
    replace = os.replace

    def interrupt(a, b):
        if b == manifests[-1]:
            raise OSError("disk full")
        return replace(a, b)

    with patch("os.replace", side_effect=interrupt):
        try:
            asset_packs.install(EXE, target, archive, False, preview["revision"])
        except OSError as error:
            assert str(error) == "disk full"
        else:
            raise AssertionError("must recover a partially applied import")
    assert contents(target) == original
    assert not (target / "prefabs").exists() and not (target / "assets").exists()
    (target / "assets").mkdir()
    (target / "assets/Kit").mkdir()
    cli(target, "--unpack", archive, fail=True)
    (target / "assets/Kit").rmdir()
    (target / "assets/kit").symlink_to(art / "kit")
    cli(target, "--unpack", archive, fail=True)
    (target / "assets/kit").unlink()
    license_file = target / "assets/LICENSE.txt"
    license_file.write_text("different")
    cli(target, "--unpack", archive, fail=True)
    assert license_file.read_text() == "different"
    license_file.unlink()
    (target / "assets/old").mkdir()
    (target / "assets/old/a b.png").touch()
    (target / "main.bid").write_text('var file="a b.png";')
    assert "已有引用" in cli(target, "--unpack", archive, fail=True)
    (target / "main.bid").write_text('var file="old/a b.png";')
    try:
        asset_packs.install(EXE, target, archive, False, preview["revision"])
    except ValueError as error:
        assert "预览后" in str(error)
    else:
        raise AssertionError("accepted a stale revision")
    assert set(cli(target, "--unpack", archive)["add"]) == expected
    assert all(f.read_bytes().startswith(b"# Keep me\n") for f in manifests)
    assert all((target / n).read_bytes() == (source / n).read_bytes() for n in expected)
    cli(target, "--strict")
    current = cli(target, "--unpack", archive)
    assert set(current["reuse"]) == expected and not current["add"] and not current["update"]
    repeat = root / "repeat.zip"
    cli(target, *args, "-o", repeat)
    assert archive.read_bytes() == repeat.read_bytes()
    (source / next(iter(history))).unlink()
    cli(source, *args, "-o", root / "missing.zip", fail=True)


if __name__ == "__main__":
    check({"asset_packs": round_trip})
