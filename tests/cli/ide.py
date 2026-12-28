"""Exercise the real editor, draft compiler, file transactions and object picker."""
import base64
from contextlib import closing, contextmanager
import http.client
import json
import os
import selectors
import signal
import subprocess
from urllib.parse import urlsplit
import zlib

from common import EXE, check


def client(url):
    peer = urlsplit(url)

    def request(path, data=None, status=200, headers=None, raw=False):
        with closing(http.client.HTTPConnection(peer.netloc, timeout=60)) as conn:
            options = {"Origin": "http://" + peer.netloc, "Content-Type": "application/json", **(headers or {})}
            if data is None:
                conn.request("GET", path, headers=options)
            else:
                conn.request("POST", path, data if isinstance(data, bytes) else json.dumps(data), options)
            reply = conn.getresponse()
            body = reply.read()
            assert reply.status == status, (reply.status, path, body[:420])
            return body if raw else json.loads(body)
    request.url = url
    return request


@contextmanager
def live(*args):
    proc = subprocess.Popen([EXE, *args], stdout=subprocess.PIPE, text=True, start_new_session=True)
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(proc.stdout, selectors.EVENT_READ)
            assert selector.select(timeout=30)
        line = proc.stdout.readline()
        assert "http://127.0.0.1:" in line, line
        yield client(line.split()[-1])
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGINT)
        proc.wait(timeout=12)


def transactions(project, api):
    bom = b"\xef\xbb\xbf"
    source = project / "script.bid"
    source.write_bytes(bom + b"var light=2;\r\n")
    source.chmod(0o640)
    initial = api("document?path=script.bid")
    assert initial["eol"] == "CRLF" and initial["bom"]
    assert initial["text"] == "var light=2;\n"
    main = api("document?path=main.bid")
    change = {**initial, "text": "var light=3;\n"}
    wrong = {**main, "revision": "stale"}
    api("save", {"files": [change, wrong]}, 409)
    assert source.read_bytes() == bom + b"var light=2;\r\n"
    saved = api("save", {"files": [change, main]})
    assert saved[0]["revision"] != initial["revision"]
    assert source.read_bytes() == bom + b"var light=3;\r\n" and source.stat().st_mode & 0o777 == 0o640
    api("save", {"files": [change]}, 409)
    history = api("history?path=script.bid")
    assert len(history) == 1
    assert api("history?path=script.bid&id=" + history[0]["id"])["revision"] == initial["revision"]
    api("create", {"path": "texts", "folder": True})
    body = "汉字\n".encode()
    row = api("upload?path=texts/test.txt", body, headers={"Content-Type": "application/octet-stream"})
    api("upload?path=texts/test.txt", body, 400, {"Content-Type": "application/octet-stream"})
    assert api("download?path=texts/test.txt", raw=True) == body
    dup = api("duplicate", {**row, "destination": "texts/b.txt"})
    dest = api("rename", {**dup, "destination": "texts/c.txt"})
    key = api("trash", dest)
    assert api("trash")[0]["path"] == "texts/c.txt"
    assert not (project / "texts/c.txt").exists()
    api("restore", key)
    assert not api("trash") and (project / "texts/c.txt").read_bytes() == body


def modules(project, api):
    src, dst = "script.bid", "texts/sun.bid"
    main = project / "main.bid"
    first = main.read_bytes()
    raw = (b'\xef\xbb\xbf// import("script")\r\nvar ref=import /* \xe6\xb5\x8b */ ("script");\r\n'
           b'var main()=>{print("import(\\"script\\")");return ref.light;}\r\n')
    main.write_bytes(raw)
    client = project / "auxiliary.bid"
    client.write_text('/* import("script") */\nvar a=import("script");\nvar b=import("script");\n')
    api("trash", api("document?path=script.bid"), 400)
    args = {**api("document?path=script.bid"), "destination": dst}
    api("rename", {**args, "destination": "wrong.name.bid", "preview": True}, 400)
    plan = api("rename", {**args, "preview": True})
    assert plan["files"] == 2 and [site["line"] for site in plan["sites"]] == [2, 3, 2]
    before = client.read_bytes()
    client.write_bytes(before + b"// new\n")
    api("rename", {**args, "revision": plan["revision"]}, 409)
    assert (project / src).is_file() and not (project / dst).exists() and main.read_bytes() == raw
    plan = api("rename", {**args, "preview": True})
    api("rename", {**args, "revision": plan["revision"]})
    assert not (project / src).exists()
    assert main.read_bytes() == raw.replace(b'*/ ("script")', b'*/ ("texts.sun")')
    assert client.read_text().count('"texts.sun"') == 2 and '/* import("script") */' in client.read_text()
    assert api("check", {})["ok"]
    main.write_bytes(first)
    client.unlink()


def compiler(api):
    assert api("check", {})["ok"]
    source = 'var main()=>{print("示例 🔎");return missing;}\n'
    result = api("check", {"path": "main.bid", "files": [{"path": "main.bid", "text": source}]})
    error = result["issues"][0]
    assert not result["ok"] and error["path"] == "main.bid" and error["line"] == 1, result
    assert error["column"] == 1 + len(source.split("missing")[0].encode("utf-16-le")) // 2, result
    assert "missing" not in api("document?path=main.bid")["text"]
    assert api("check", {})["ok"]


def levels(project, api):
    body = """level Example {
    entity Lens { type=camera; pos=0,1,4; target=0,0.5,0; fov=40; }
    entity Sun { type=sun; direction=0,-1,-0.3; intensity=2; }
    entity Piece { type=box; pos=0,0.5,0; size=1,1,1; color=1,0.2,0.1; }
}
"""
    path = "assets/Example.tnm"
    if not (project / "assets").is_dir():
        api("create", {"path": "assets", "folder": True})
    api("create", {"path": path, "text": body})
    api("duplicate", {"path": path, "destination": "assets/Copy.tnm"})
    assert (project / "assets/Copy.tnm").read_text() == body.replace("level Example", "level Copy")
    args = {"path": path, "text": body, "width": 640}
    view = api("scene", {**args, "changes": [{"op": "set", "entity": "Piece", "fields": {"pos": [0.2, 0.5, 0]}}]})
    ids = zlib.decompress(base64.b64decode(view["ids"]))
    assert len(ids) == 640 * 360 * 4 and any(ids)
    assert base64.b64decode(view["image"]).startswith(b"\x89PNG")
    assert view["nodes"][3]["name"] == "Piece" and view["nodes"][3]["values"]["pos"][0] > 0.19
    assert view["text"] != body and (project / path).read_text() == body
    result = api("publish", {**args, "prefab": {"entity": "Piece", "prefab": "Cube"}})
    version = result["items"][0]["version"]
    instance = dict(op="instantiate", name="Other", entity="Game", prefab="Cube", version=version)
    updated = api("scene", {**args, "changes": [instance], "outline": True})
    assert updated["nodes"][-1]["name"] == "Other" and "tenon-prefab" in updated["text"]
    assert api("thumbnail?path=" + path, raw=True).startswith(b"\x89PNG")


def ide(root):
    with live("editor", "--projects", root) as hub:
        assert "meridian" in hub("/projects")["templates"]
        hub("/open", {"name": "../elsewhere"}, 400)
        url = hub("/create", {"name": "Game", "template": "starter"})["url"]
        assert url.endswith("/editor/") and hub("/open", {"name": "Game"})["url"] == url
        project, request = root / "Game", client(url)
        assert b'app.js' in request("/editor/", raw=True)
        assert b'@codemirror' in request("/editor/notices.txt", raw=True)

        def api(name, *args, **kwargs):
            return request("/editor/api/" + name, *args, **kwargs)

        assert api("tree")["title"] == "Game"
        assert "$sdk/engine/app/player.bid" in api("sdk")
        assert "main.bid" in api("sources")["files"]
        assert api("document?path=$sdk/engine/app/player.bid")["editable"] is False
        api("create", {"path": "wrong.txt"}, 403, {"Origin": "http://localhost:1234"})
        (project / "external").symlink_to(root)
        for bad in ["external/test.bid", "../test.bid", "build/file.bid", ".tenon/config.txt", "$sdk/engine/a.bid"]:
            api("create", {"path": bad}, 400)
        assert "external" not in {f["path"] for f in api("tree")["items"]}
        (project / "external").unlink()
        compiler(api)
        transactions(project, api)
        modules(project, api)
        levels(project, api)
    with live("edit", root / "Game") as request:
        assert request("/editor/api/tree")["title"] == "Game"


if __name__ == "__main__":
    check({"ide": ide})
