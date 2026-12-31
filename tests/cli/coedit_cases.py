"""Two independent clients, with no shared state except the local editor server."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import sys

from common import ROOT
from ide_host import live

LIVE = "/editor/api/coedit"
SAVE = "/editor/api/save"


def collaboration(root):
    project = root / "Reef"
    (project / "assets").mkdir(parents=True)
    (project / "bid.mod").write_text("module demo\n")
    (project / "main.bid").write_text("var main() => 0;\n")
    scene = "assets/Ocean.tnm"
    one = 'level Ocean {\n    # 冰\n    entity Cup { type=box; pos=0,1,0; size=1,1,1; }\n}\n'
    disk = project / scene
    disk.write_bytes(one.replace("\n", "\r\n").encode("utf-8-sig"))
    revision = hashlib.sha256(disk.read_bytes()).hexdigest()
    up, wide = one.replace("0,1,0", "0,2,0"), one.replace("1,1,1", "4,1,1")
    both = up.replace("1,1,1", "4,1,1")
    with live("editor", project) as request:
        def send(key="", base=0, op="pulse", status=200, **rest):
            return request(LIVE, dict(path=scene, key=key, base=base, revision=revision, op=op, **rest), status)

        def save(key, base, text, status=200, extra=()):
            change = dict(path=scene, version=base, revision=revision, text=text, session=key)
            return request(SAVE, {"files": [*extra, change]}, status)

        a = send(op="join", name="甲")
        b = send(op="join", name="乙")
        alice, bob = a["key"], b["key"]
        assert alice != bob and a["text"] == one and alice not in str(b)
        send(op="join", name=" 甲 ", status=409)
        send(op="join", name="\u200b", status=400)
        send(key="nobody", status=409)
        send(alice, text="A" * 524289, status=400)
        send(alice, base=True, status=400)
        send(alice, text=one + "\0", status=400)
        with ThreadPoolExecutor(2) as pool:
            left = pool.submit(send, alice, text=up, line=3, column=22, entity="Cup")
            right = pool.submit(send, bob, text=wide, line=3, column=37)
            first, second = left.result(), right.result()
        if second.get("ack"):
            first, second = second, first
            alice, bob = bob, alice
            up, wide = wide, up
        assert first["ack"] and second["candidate"] == both and second["version"] == 1, second
        assert send(bob, 1, text=both)["ack"]
        current = send(alice)
        assert current["users"][0]["entity"] == "Cup"
        assert current["dirty"] and current["text"] == both
        assert disk.read_text(encoding="utf-8-sig") == one
        assert "text" not in send(alice, 2, seen=2)
        send(bob, 2, "undo", target=1, status=409)
        result = send(alice, 2, "undo", target=1)
        assert result["text"] == wide and result["version"] == 3, result
        send(alice, 3, "undo", target=1, status=409)
        send(alice, 3, "lock")
        assert send(bob, 3, text="X")["version"] == 3
        send(bob, 3, "unlock", status=409)
        save(bob, 3, wide, 409)
        save(alice, 2, wide, 409)
        save(alice, 3, "other", 409)
        save("", 3, wide, 409)
        main = project / "main.bid"
        old = main.read_bytes()
        extra = {"path": "main.bid", "revision": hashlib.sha256(old).hexdigest(), "text": "untouched"}
        save(alice, 1, up, 409, [extra])
        assert main.read_bytes() == old
        meta = save(alice, 3, wide)
        assert disk.read_bytes() == wide.replace("\n", "\r\n").encode("utf-8-sig")
        synced = send(bob, 3)
        assert not synced["dirty"] and synced["disk"]["revision"] == meta[0]["revision"]
        revision = meta[0]["revision"]
        send(alice, 3, "unlock")
        local, peer = wide.replace("box", "sphere"), wide.replace("box", "plane")
        send(alice, 3, text=local)
        conflict = send(bob, 3, text=peer)
        assert len(conflict["conflicts"]) == 1 and not conflict["candidate"], conflict
        assert send(bob, 3, text=peer, against=3, choices={"0": "local"})["conflicts"]
        assert send(bob, 3, text=peer, against=4, choices={"0": "incoming"})["candidate"] == local
        assert send(bob, 3, text=peer, against=4, choices={"0": "local"})["candidate"] == peer
        send(bob, 4, text=peer)
        send(alice, 5, "undo", target=4, status=409)
        send(bob, 5, "leave")
        send(bob, 5, status=409)
        disk.write_text("outside")
        save(alice, 5, peer, 409)
        send(alice, 5, status=409)
        assert disk.read_text() == "outside"
        stress(request, project)
    expiry()


def stress(request, project):
    path = "assets/Cloud.tnfx"
    text = '{"duration":2,"wind":0}\n'
    (project / path).write_text(text)
    data = dict(path=path, revision=hashlib.sha256(text.encode()).hexdigest())
    join = request(LIVE, {**data, "op": "join", "name": "A"})
    client = {**data, "op": "pulse", "key": join["key"]}
    request(LIVE, {**client, "base": 0, "text": text.replace("2", "3")})
    both = request(LIVE, {**client, "base": 0, "text": text.replace("0", "1")})
    assert json.loads(both["candidate"]) == {"duration": 3, "wind": 1}
    for version in range(1, 38):
        request(LIVE, {**client, "base": version, "text": str(version)})
    request(LIVE, {**client, "base": 1, "text": text}, 409)
    assert request(LIVE, {**client, "base": 0})["text"] == "37"
    request(LIVE, {**client, "op": "leave"})
    assert request(LIVE, {**data, "op": "join", "name": "B"})["text"] == text


def expiry():
    sys.path[:0] = [str(ROOT / "editor"), str(ROOT / "editor/publish")]
    from ide.shared_draft import Draft, LEASE
    doc = Draft({"text": "", "revision": "old"})
    a = doc.join({"name": "甲", "revision": "old"})
    b = doc.join({"name": "乙", "revision": "old"})
    doc.owner = a["mine"]
    now = doc.member(a["key"])["seen"] + LEASE + 1
    doc.member(b["key"])["seen"] = now
    doc.prune(now)
    assert not doc.owner and list(doc.members) == [b["key"]]
    for i in range(20):
        doc.append(doc.member(b["key"]), str(i) + "灯" * 170000)
    assert doc.size <= 4 << 20 and len(doc.history) <= 9
