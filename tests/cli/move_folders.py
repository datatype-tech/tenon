"""Moving a directory preserves members, edges, recipes and empty subfolders."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from unittest.mock import patch
from urllib.parse import unquote

from common import EXE, ROOT, check
sys.path.insert(0, str(ROOT / "editor"))
from library.moves import move


def run(root):
    assets, textures = root / "assets", root / "sources/原画"
    models = assets / "组"
    textures.mkdir(parents=True)
    (models / "empty/tree").mkdir(parents=True)
    (models / "empty").chmod(0o750)
    (root / "bid.mod").touch()
    icon = ROOT / "samples/meridian/assets/fern_02/opacity.png"
    for path in (textures / "leaf.png", models / "a b.png", assets / "independent.png"):
        shutil.copy(icon, path)
    (models / "README").write_bytes(b"test")
    (models / "test.gltf").write_text(json.dumps(dict(
        images=[dict(uri="a%20b.png"), dict(uri="../independent.png")])))
    (assets / "external.gltf").write_text('{"images":[{"uri":"%E7%BB%84/a%20b.png"}]}')
    (models / "Level.tnm").write_text('level Level { entity A { type=box; albedo_map="a b.png"; } }')
    main = assets / "Main.tnm"
    main.write_text('level Main { entity Box { type=box; albedo_map="组/a b.png"; } }')
    doc = root / "main.bid"
    doc.write_bytes(('// "组/a b.png"\r\nvar a="/组/a b.png";\r\nvar b="assets/组/Level.tnm";').encode())
    skin = root / "tenon.web.css"
    skin.write_text("url({{TENON_ASSET:组/a b.png}})")
    stream = root / "tenon.stream"
    stream.write_text("# assets/组/Area.tnw\n  world assets/组/Area.tnw\nassets/组/a b.png\n")
    table = dict(version=1, regions=[dict(name="A", level="Level.tnm", radius=2, files=["a b.png"])])
    (models / "Area.tnw").write_text(json.dumps(table))
    recipes = root / "tenon.imports"
    rules = [dict(tool="mipmap", source="sources/原画/leaf.png", output="assets/组/gen/leaf.tvt")]
    recipes.write_text(json.dumps(dict(schema=1, rules=rules)))

    def cli(*args):
        p = subprocess.run([EXE, "assets", root, "--strict", "--json", *args],
                           capture_output=True, text=True, timeout=45)
        assert not p.returncode, (p.stderr, p.stdout[-400:])
        return json.loads(p.stdout)

    def state():
        return {p: (sha256(p.read_bytes()).digest() if p.is_file() else p.stat().st_mode)
                for p in root.rglob("*")}

    def reject(err, dst="assets/画廊/新 组", **opts):
        try:
            move(EXE, root, "assets/组", dst, **opts)
            assert False, (err, dst)
        except ValueError as error:
            assert err in str(error), (err, str(error))

    cli("--rebuild")
    src, dest = "assets/组", "assets/画廊/新 组"
    result = root / dest
    move(EXE, root, "sources/原画", "sources/art/Leaf")
    assert json.loads(recipes.read_text())["rules"][0]["source"] == "sources/art/Leaf/leaf.png"
    initial = state()
    reject("子目录", "assets/组/child")
    reject("已存在", "assets/Main.tnm")
    reject("根目录", "sources/组")
    reject("跨平台", "assets/PRN")
    reject("--rewrite-literals")
    extra = models / "untracked"
    extra.symlink_to(textures.parent)
    reject("符号链接")
    extra.unlink()
    os.mkfifo(extra)
    reject("特殊文件")
    extra.unlink()
    for file, detail in [(".sidecar", "索引"), ("readme", "大小写"), ("out", "索引"), ("x*", "跨平台")]:
        bad = models / file
        bad.touch()
        reject(detail)
        bad.unlink()
    assert state() == initial
    preview = cli("--move", src, dest, "--rewrite-literals", "--dry-run")
    assert preview["moved"] == 6 and preview["directory"] and preview["literals"] == 2
    assert preview["scripts"] == ["main.bid"] and not result.exists()
    extra.mkdir()
    reject("重新预览", literals=True, revision=preview["revision"])
    extra.rmdir()

    actual = os.replace
    def interrupt(old, new):
        if new == main and not str(old).endswith(".old"):
            assert result.is_dir()
            raise OSError("write interrupted")
        return actual(old, new)

    with patch("os.replace", side_effect=interrupt):
        try:
            move(EXE, root, src, dest, literals=True)
            assert False
        except OSError as error:
            assert str(error) == "write interrupted"
    assert state() == initial
    done = move(EXE, root, src, dest, literals=True, revision=preview["revision"])
    assert done["revision"] == preview["revision"] and not models.exists()
    assert (result / "empty/tree").is_dir() and (result / "empty").stat().st_mode & 0o777 == 0o750
    assert (result / "README").read_bytes() == b"test"
    assert json.loads((result / "Area.tnw").read_text()) == table
    assert "画廊/新 组/a b.png" in main.read_text()
    assert doc.read_bytes() == '// "组/a b.png"\r\nvar a="/画廊/新 组/a b.png";\r\nvar b="assets/画廊/新 组/Level.tnm";'.encode()
    assert skin.read_text() == "url({{TENON_ASSET:画廊/新 组/a b.png}})"
    assert stream.read_text() == "# assets/组/Area.tnw\n  world " + dest + "/Area.tnw\n" + dest + "/a b.png\n"
    assert unquote(json.loads((assets / "external.gltf").read_text())["images"][0]["uri"]) == "画廊/新 组/a b.png"
    images = json.loads((result / "test.gltf").read_text())["images"]
    assert [x["uri"] for x in images] == ["a%20b.png", "../../independent.png"]
    key = dest + "/gen/leaf.tvt"
    assert json.loads(recipes.read_text())["rules"][0]["output"] == key
    assert set(json.loads((root / "tenon.imports.lock").read_text())["outputs"]) == {key}
    cli("--why", key)
    stable = state()
    cli("--rebuild")
    assert state() == stable


check({"move_folders": run})
