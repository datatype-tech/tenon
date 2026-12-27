"""Exercise the real Bid editor, its preview renderer and the loopback workspace."""
from contextlib import closing
import http.client
import json
import os
from pathlib import Path
import selectors
import shutil
import signal
import subprocess
import sys
from urllib.parse import urlsplit

from common import check, EXE, ROOT, run
sys.path.insert(0, str(ROOT / "editor"))
from workspace import Conflict, Workspace  # noqa: E402


SOURCE = """level Desk {
    # 备注：保存时不重写其他字段 🪴
    entity Lens { type=camera; pos=-1,1.4,4; target=0,0.9,0; fov=36; }
    entity Dark { type=material; color=0.1,0.11,0.16; }
    entity Block { type=box; size=4,0.1,3; material=Dark; }
    entity Rack { type=group; rot=0,15,0; size=1.2,1.2,1;
        entity Orb { type=sphere; pos=0,0.75,0; label="文字"; }
    }
}
""".replace("\n", "\r\n").encode()


def rejects(call, reason=ValueError):
    try:
        call()
    except reason:
        return
    raise AssertionError("Expected a rejected operation")


def workflow(level):
    ws = Workspace(EXE, level, 192, 108)

    def update(action, *changes):
        return ws.update({"revision": ws.revision, "action": action, "changes": list(changes)})

    assert ws.state()["revision"] == 0 and not ws.state()["dirty"]
    original = ws.view
    assert b'"declarations":6' in original
    for change in [
        {"op": "remove", "entity": "Game"},
        {"op": "remove", "entity": "Dark"},
        {"op": "copy", "entity": "Rack", "name": "Second"},
        {"op": "set", "entity": "Orb", "fields": {"size": [0, 1, 1]}},
        {"op": "set", "entity": "Orb", "fields": {"pos": [1, 2]}},
        {"op": "set", "entity": "Orb", "fields": {"src": "demo.gltf"}},
        {"op": "set", "entity": "Lens", "fields": {"contrast": 99}},
        {"op": "add", "entity": "Game", "kind": "missing", "name": "New"},
        {"op": "add", "entity": "Game", "kind": "box", "name": "Orb"},
    ]:
        rejects(lambda: update("apply", change))
        assert ws.cursor == ws.revision == 0 and ws.view == original
    add = {"op": "add", "entity": "Rack", "kind": "bevel", "name": "New", "material": "Dark"}
    remove = {"op": "remove", "entity": "New"}
    assert not update("apply", add, remove)["dirty"]
    assert ws.history[0] == SOURCE and ws.cursor == 0
    move = {"op": "set", "entity": "Orb", "fields": {"pos": [0, 0.8, 0], "metallic": 0.43}}
    result = update("apply", move, add, {"op": "copy", "entity": "New", "name": "Second"})
    assert result["dirty"] and result["undo"] and not result["redo"]
    draft = ws.history[1]
    assert b"pos=[0,0.8,0]" in draft and b"metallic=0.43" in draft
    assert draft.count(b"material=Dark;") == 3 and b"\r\n        entity Second" in draft
    assert SOURCE.split(b"entity Orb")[0] == draft.split(b"entity Orb")[0]
    assert draft.count(b"\n") == draft.count(b"\r\n") and level.read_bytes() == SOURCE
    rejects(lambda: ws.update({"action": "save", "revision": 0}), Conflict)
    assert update("undo")["redo"] and ws.history[ws.cursor] == SOURCE
    assert update("redo")["dirty"]
    assert not update("save")["dirty"] and level.read_bytes() == draft
    assert level.stat().st_mode & 0o777 == 0o640
    update("apply", {"op": "remove", "entity": "Rack"})
    assert b"entity Orb" not in ws.history[ws.cursor]
    external = SOURCE + "# 外部编辑\n".encode()
    level.write_bytes(external)
    rejects(lambda: update("save"), Conflict)
    assert level.read_bytes() == external and ws.cursor == 2
    assert not update("reload")["dirty"] and len(ws.history) == 1
    assert ws.history == [external] and not list(level.parent.glob(".tenon-*"))
    update("photo")
    assert b'"backend":"cpu"' in ws.view


def live(level):
    server = subprocess.Popen([EXE, "edit", level, "--width", "320"], stdout=subprocess.PIPE,
                              text=True, start_new_session=True)
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(server.stdout, selectors.EVENT_READ)
            assert selector.select(timeout=35), "Timed out opening editor"
        url = server.stdout.readline().split()[-1]
        assert url.startswith("http://127.0.0.1:")
        host = urlsplit(url).netloc

        def request(path, data=None):
            with closing(http.client.HTTPConnection(host, timeout=20)) as conn:
                options = {"Content-Type": "application/json", "Origin": url.rstrip("/")}
                if data is None:
                    conn.request("GET", path)
                else:
                    conn.request("POST", path, json.dumps(data), options)
                response = conn.getresponse()
                return response.status, response.read()

        status, html = request("/assets")
        assert status == 200 and b'"draft":"Desk.tnm"' in html
        assert request("/draft") == (200, level.read_bytes())
        assert request("/action", {"action": "save", "revision": -1})[0] == 409
        assert request("/action", {"action": "unknown", "revision": 0})[0] == 400
        if shutil.which(os.environ.get("CHROME", "google-chrome")) and shutil.which("node") and subprocess.run(
                ["node", "-e", "process.exit(typeof WebSocket==='function'?0:1)"]).returncode == 0:
            subprocess.run(["node", Path(__file__).with_suffix(".mjs"), url], check=True, timeout=80)
            saved = level.read_bytes()
            assert b"fov=31;" in saved and b"box_1" not in saved and b"pos=0,0.75,0" in saved
        assert not json.loads(request("/state")[1])["dirty"]
    finally:
        if server.poll() is None:
            os.killpg(server.pid, signal.SIGTERM)
        server.wait(timeout=5)


def editor(root):
    path = root / "可编辑 场景"
    path.mkdir()
    level = path / "Desk.tnm"
    level.write_bytes(SOURCE)
    level.chmod(0o640)
    workflow(level)
    live(level)
    # A draft can use a temporary filename and keep the real asset directory.
    draft = root / "preview.tnm"
    shutil.copyfile(ROOT / "samples/meridian/assets/forest_slope.hdr", path / "Sky.hdr")
    draft.write_bytes(SOURCE.replace(b"    #", b'    entity Sky {type=sky; environment="Sky.hdr";}\r\n    #'))
    run("--scene", level, "--draft", draft, "--quality", "live", "--width", 96, "--height", 54,
        "-o", root / "test.png")
    run("--scene", "studio", "--draft", draft, expect=2, directory=root)
    assert b"Sky.hdr" not in level.read_bytes()


check({"editor": editor})
