"""Pinned prefab bases, compressed file sidecars, authoring text and rollback."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
from unittest.mock import patch

from common import EXE, ROOT, check
sys.path.insert(0, str(ROOT / "editor"))
from library.moves import move
from library.document import MARK
from library.expand import snapshot, overrides
from library.store import Store
from library.document import Document


def main(root):
    assets, kit = root / "assets", root / "prefabs"
    models = assets / "models"
    models.mkdir(parents=True)
    (kit / ".history").mkdir(parents=True)
    (root / "bid.mod").touch()
    (root / "main.bid").write_bytes(b'// "models/a b.png"\r\nvar part="/models/a b.png";\r\n')
    original = models / "a b.png"
    shutil.copy(ROOT / "samples/meridian/assets/fern_02/opacity.png", original)
    hud = assets / "tenon.hud.json"
    hud.write_text(json.dumps(dict(version=1, widgets=[
        dict(type="image", id="leaf", src="models/a b.png", w=12, h=12)])))
    (assets / "click.wav").write_bytes(b"cue")
    film = assets / "Gallery.film.json"
    cues = {k: [[0, "click.wav", 1, 0, 1, 0, 0, False]] for k in ("music", "effects", "ambience")}
    film.write_text(json.dumps(dict(cues, speech=[[0, "click.wav", 0.3, 1.0]])))
    scene = assets / "Gallery.tnm"

    def prefab(name, body, prior=False):
        data = dict(entity=body, schema=2 if MARK.search(body) else 1, origin="Gallery.tnm")
        raw = json.dumps(data).encode()
        key = sha256(raw).hexdigest()
        path = kit / ".history" / f"{key}.tnpf" if prior else kit / f"{name}.tnpf"
        path.write_bytes(raw)
        return key

    leaf = 'entity Leaf { type=box; albedo_map="models/a b.png"; roughness=0.2; }'
    old = prefab("Leaf", leaf, True)
    head = prefab("Leaf", leaf.replace("0.2", "0.7"))
    part = f'entity Bulb {{\n # @tenon-prefab Leaf {old}\n type=box; albedo_map="models/a b.png"; roughness=0.3; }}'
    lamp = prefab("Lamp", 'entity Lamp { type=group;\n' + part + '\n}')
    scene.write_bytes(('level Gallery {\n  # 中文 "models/a b.png"\n'
                       f'  entity North {{\n    # @tenon-prefab Lamp {lamp}\n    type=group;\n'
                       '    entity North__Bulb { type=box; albedo_map="models/a b.png"; roughness=0.4; }\n'
                       '  }\n}\n').replace("\n", "\r\n").encode())
    body = json.dumps(dict(asset=dict(version="2.0"), images=[{"uri":"a%20b.png"}])).encode()
    (models / "Obj.gltf").write_bytes(body)
    body += b" " * (-len(body) % 4)
    tail = struct.pack("<I4sI", 4, b"BIN\0", 19)
    glb = models / "Obj.glb"
    glb.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 20+len(body)+len(tail), len(body), b"JSON") + body + tail)
    (root / "tenon.web.css").write_text("url({{TENON_ASSET:models/a b.png}})")
    world = dict(version=1, regions=[dict(name="West", level="Gallery.tnm", radius=2, files=["models/a b.png"])])
    (assets / "Garden.tnw").write_text(json.dumps(world))
    (assets / "Zones.json").write_text(json.dumps(world))
    (root / "tenon.stream").write_bytes(b"# world assets/Garden.tnw\r\nworld assets/Garden.tnw\r\n")
    rules = [dict(tool="mipmap", source="assets/models/a b.png", output="assets/leaf.tvt")]
    (root / "tenon.imports").write_text(json.dumps(dict(schema=1, rules=rules)))

    def cli(*args, fails=None):
        p = subprocess.run([EXE, "assets", root, "--json", "--strict", *args],
                           capture_output=True, text=True, timeout=60)
        if fails is not None:
            assert p.returncode and fails in p.stderr + p.stdout, (p.stderr, p.stdout[:500])
            return
        assert not p.returncode, (p.args, p.stderr, p.stdout[-1050:])
        return json.loads(p.stdout)

    def state():
        return {str(p.relative_to(root)):sha256(p.read_bytes()).hexdigest()
                for p in root.rglob("*") if p.is_file()}

    cli("--rebuild")
    rename = ("assets/models/a b.png", "assets/纹理/雨 后.png")
    source = cli()
    assert any(e["entity"] == "leaf" and e["to"] == rename[0] for e in source["edges"])
    assert {e["field"] for e in source["edges"] if e["to"] == "assets/click.wav"} >= {*cues, "speech"}
    cli("--move", "assets/click.wav", "assets/sfx/selection.wav")
    updated = json.loads(film.read_text())
    assert updated["speech"] == [[0, "sfx/selection.wav", 0.3, 1.0]]
    for key in cues:
        assert updated[key][0][1] == "sfx/selection.wav"
    saved = state()
    cli("--move", *rename, fails="--rewrite-literals")
    draft = cli("--move", *rename, "--rewrite-literals", "--dry-run")
    assert draft["preview"] and draft["literals"] == 1 and "prefabs/Lamp.tnpf" in draft["files"]
    assert saved == state()
    try:
        move(EXE, root, *rename, literals=True, revision="previous")
        assert False, "stale preview"
    except ValueError as e:
        assert "重新预览" in str(e)
    real = os.replace
    def fail(src, dst):
        if dst == kit / "Lamp.tnpf" and not str(src).endswith(".old"):
            raise OSError("injected")
        return real(src, dst)
    with patch("os.replace", side_effect=fail):
        try:
            move(EXE, root, *rename, literals=True)
            assert False, "commit failure"
        except OSError as e:
            assert "injected" in str(e)
    assert state() == saved and not (root / rename[1]).parent.exists()
    done = cli("--move", *rename, "--rewrite-literals")
    assert not done["preview"] and done["revision"] == draft["revision"]
    assert json.loads(hud.read_text())["widgets"][0]["src"] == "纹理/雨 后.png"
    assert not original.exists() and (root / rename[1]).is_file()
    assert (root / "main.bid").read_bytes() == '// "models/a b.png"\r\nvar part="/纹理/雨 后.png";\r\n'.encode()
    assert "纹理/雨 后.png" in (root / "tenon.web.css").read_text()
    assert b"../%E7%BA%B9%E7%90%86/" in glb.read_bytes() and glb.read_bytes().endswith(tail)
    assert struct.unpack_from("<I", glb.read_bytes(), 8)[0] == glb.stat().st_size
    assert str(root) not in scene.read_text() and b"\r\n" in scene.read_bytes()
    assert b'# \xe4\xb8\xad\xe6\x96\x87 "models/a b.png"' in scene.read_bytes()
    assert all((kit / ".history" / (k+".tnpf")).is_file() for k in [old, head, lamp])
    store = Store(EXE, scene)
    doc = Document(EXE, scene, scene.read_text())
    key = doc.links["North"][2]
    assert key == store.load("Lamp")[1] and key != lamp
    pin = MARK.search(store.load("Lamp")[0]["entity"])[2]
    assert pin != store.load("Leaf")[1] and "roughness=0.2" in store.load("Leaf", pin)[0]["entity"]
    local = overrides(snapshot(store, "Lamp", key, "North", {}), doc, "North")
    assert len(local) == 1 and "roughness" in str(local)
    cli("--move", "assets/Gallery.tnm", "assets/halls/North.tnm")
    assert '"../纹理/雨 后.png"' in (assets / "halls/North.tnm").read_text()
    assert store.load("Lamp")[0]["origin"] == "halls/North.tnm"
    assert json.loads((assets / "Zones.json").read_text())["regions"][0]["level"] == "halls/North.tnm"
    first_pin = store.load("Lamp")[1]
    cli("--move", "assets/halls", "assets/exhibits/West")
    current = assets / "exhibits/West/North.tnm"
    assert '"../../纹理/雨 后.png"' in current.read_text()
    assert store.load("Lamp")[0]["origin"] == "exhibits/West/North.tnm"
    assert store.load("Lamp")[1] != first_pin and store.path("Lamp", first_pin).exists()
    doc = Document(EXE, current, current.read_text())
    key = doc.links["North"][2]
    assert key == store.load("Lamp")[1]
    assert len(overrides(snapshot(Store(EXE, current), "Lamp", key, "North", {}), doc, "North")) == 1
    cli("--move", "assets/Garden.tnw", "assets/Path.tnw")
    assert (root / "tenon.stream").read_bytes() == b"# world assets/Garden.tnw\r\nworld assets/Path.tnw\r\n"
    cli("--move", "assets/leaf.tvt", "assets/data/new.tvt")
    cli("--why", "assets/data/new.tvt")
    unchanged = state()
    cli("--move", "assets/Path.tnw", "assets/nested/Path.tnw", fails="清单所在目录")
    cli("--move", "assets/data/new.tvt", "assets/../lose.tvt", fails="无效")
    cli("--move", "assets/data/new.tvt", "assets/data/new.tvt", fails="已存在")
    target = assets / "other"
    target.symlink_to(kit)
    cli("--move", "assets/data/new.tvt", "assets/other/name.tvt", fails="符号链接")
    target.unlink()
    assert state() == unchanged


check({"move_assets": main})
