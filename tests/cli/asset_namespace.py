"""Namespace an asset archive without retargeting existing scripts or pinned overrides."""
from hashlib import sha256
import json
import re
import shutil
import subprocess

from common import EXE, ROOT, check
from asset_packs import asset_packs, cli, contents, prefab, project


def verify_pins(root, prefix):
    item = (root / "assets" / prefix / "Gallery.tnm").read_text()
    for name in ("Rack", "Lamp"):
        key = prefix + "_" + name
        version = re.search(r"@tenon-prefab " + key + r" ([0-9a-f]{64})", item)[1]
        head = (root / "prefabs" / (key + ".tnpf")).read_bytes()
        frozen = (root / "prefabs/.history" / (version + ".tnpf")).read_bytes()
        assert sha256(frozen).hexdigest() == version and head != frozen
        assert json.loads(head)["origin"] == json.loads(frozen)["origin"] == prefix + "/kit/Old.tnm"
        item = json.loads(frozen)["entity"]
    assert "../retired.png" in item


def transfer(root):
    src, dest = project(root / "Original"), project(root / "Museum")
    for project_root in (src, dest):
        (project_root / "assets").mkdir()
        prefab(project_root)
    (dest / "assets/retired.png").write_bytes(b"another unrelated object")
    (dest / "main.bid").write_text('var scene = "Gallery.tnm";')
    art = src / "assets"
    (art / "kit").mkdir()
    (art / "kit/mesh.bin").write_bytes(b"mesh")
    (art / "kit/model.gltf").write_text(json.dumps(dict(buffers=[dict(uri="mesh.bin")])))
    (art / "Hall.tnm").write_text('level Hall { entity Art { type=model; src="kit/model.gltf"; } }')
    layout = dict(version=1, regions=[dict(name="Main", radius=3, level="Hall.tnm")])
    (art / "World.json").write_text(json.dumps(layout))
    subprocess.run([EXE, "assets", src, "--world", art / "World.json", "-o", art / "World.tnw"], check=True)
    (src / "tenon.stream").write_text("world assets/World.tnw\n")
    roots = ("Gallery.tnm", "World.json", "World.tnw")
    archive = root / "Hall.zip"
    cli(src, *(a for r in roots for a in ("--pack", "assets/" + r)), "-o", archive)
    before = contents(dest)
    cli(dest, "--unpack", archive, fail=True)
    for bad in ("CON", "bad name", "../Trap", ".", "", "n"*96, "9name"):
        cli(dest, "--unpack", archive, "--namespace", bad, fail=True)
    args = ("--unpack", archive, "--namespace")
    preview = cli(dest, *args, "East", "--dry-run")
    assert set(preview["roots"]) == {"assets/East/" + r for r in roots}
    assert "prefabs/East_Lamp.tnpf" in preview["add"]
    try:
        asset_packs.install(EXE, dest, archive, False, preview["revision"], "West")
        raise AssertionError("a modified namespace must invalidate the preview")
    except ValueError as e:
        assert "预览后" in str(e)
    assert before == contents(dest)
    installed = cli(dest, *args, "East")
    assert preview["revision"] == installed["revision"]
    assert all((dest / path).read_bytes() == data for path, data in before.items())
    verify_pins(dest, "East")
    assert (dest / "tenon.stream").read_text().strip() == "world assets/East/World.tnw"
    assert (dest / "assets/East/kit/mesh.bin").read_bytes() == b"mesh"
    again = cli(dest, *args, "East")
    assert not again["add"] and not again["update"] and set(again["reuse"]) == set(installed["add"])
    cli(dest, *args, "West")
    verify_pins(dest, "West")
    graph = cli(dest, "--strict", "--why", "assets/Gallery.tnm")
    assert any(edge["from"] == "main.bid" for edge in graph["why"])
    repack = root / "Repack.zip"
    result = cli(dest, *(a for r in preview["roots"] for a in ("--pack", r)), "-o", repack)
    assert set(result["files"]) == set(installed["add"])
    clean = project(root / "Reimport")
    cli(clean, "--unpack", repack)
    verify_pins(clean, "East")
    cli(clean, "--strict")
    cli(dest, "--move", "assets/East/Gallery.tnm", "assets/East/Moved.tnm")
    assert (dest / "main.bid").read_text() == 'var scene = "Gallery.tnm";'
    with_sources(root, src, dest)


def with_sources(root, src, dest):
    source = "sources/Leaf.png"
    output = "assets/Leaf.tvt"
    rule = dict(tool="mipmap", source=source, output=output, tiles=True)
    (src / "sources").mkdir()
    shutil.copyfile(ROOT / "samples/meridian/assets/fern_02/opacity.png", src / source)
    (src / "tenon.imports").write_text(json.dumps(dict(schema=1, rules=[rule])))
    (src / "tenon.stream").write_text(output + "\n")
    cli(src, "--rebuild", "--strict")
    archive = root / "Leaves.zip"
    cli(src, "--pack", output, "--with-sources", "-o", archive)
    args = ("--unpack", archive, "--namespace", "East")
    added = cli(dest, *args)
    output = "assets/East/Leaf.tvt"
    source = "sources/East/Leaf.png"
    assert set(added["add"]) == {output, source}
    assert added["rules"] == [dict(rule, output=output, source=source)]
    assert output in (dest / "tenon.stream").read_text().splitlines()
    stable = contents(dest)
    assert not cli(dest, *args)["add"]
    cli(dest, "--rebuild", "--strict")
    assert stable == contents(dest)
    graph = cli(dest, "--strict", "--why", source)
    assert any(item["from"] == output for item in graph["why"])
    (dest / source).write_bytes(b"local modifications")
    cli(dest, *args, fail=True)
    assert (dest / source).read_bytes() == b"local modifications"


if __name__ == "__main__":
    check({"asset_namespace": transfer})
