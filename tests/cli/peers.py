"""Room emulation runs only on the game's separate origin and dies with its preview."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
import json
from pathlib import Path
from types import SimpleNamespace
import sys
import tempfile
from threading import Lock
import time
from urllib.parse import urlsplit

root = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(root / "editor"), str(root / "editor/publish")]
from ide.preview import Busy, close, runtime, multiplayer


def query(address, path, status, data=None, origin=None):
    target = urlsplit(address)
    client = HTTPConnection(target.hostname, target.port, timeout=3)
    try:
        if data is None:
            client.request("GET", target.path + path)
        else:
            body = data if isinstance(data, bytes) else json.dumps(data)
            headers = {"Origin": origin or "http://" + target.netloc}
            client.request("POST", target.path + path, body, headers)
        reply = client.getresponse()
        result = reply.read()
        assert status == reply.status, (path, reply.status, result)
        return json.loads(result) if data is not None and status == 200 else result
    finally:
        client.close()


def exercise(server):
    config = dict(clients=4, lag=0, jitter=0, loss=20)
    for bad in [dict(clients=1), dict(clients=True), dict(lag=801), dict(jitter=-1), dict(loss=31)]:
        try:
            runtime(server, 7, {**config, **bad})
        except ValueError:
            continue
        raise AssertionError(bad)
    lab = runtime(server, 7, config)
    base = lab["url"]
    command = lambda op, **kwargs: multiplayer(server, dict(op=op, session=lab["session"], **kwargs))
    assert b"__room" in query(base, "network.js", 200)
    assert b"bridge.js" in query(base, "index.html", 200)
    join = dict(v=1, room="stage", op="match", mode="free", seats=2)
    query(base, "__room/1", 404, join, "http://" + server.host)
    query(base, "__room/0", 404, join)
    query(base, "__room/1", 413, b"0" * 8193)
    query(base, "__room/1", 400, b"{")
    parties = [query(base, f"__room/{i+1}", 200, join) for i in range(4)]
    assert len({p["room"] for p in parties}) == 2
    assert len({p["you"] for p in parties}) == 4
    packet = dict(v=1, room=parties[0]["room"], lease=parties[0]["lease"], op="input", x=600, z=100, buttons=0)
    for i in range(1, 12):
        query(base, "__room/1", 204 if i % 5 == 0 else 200, dict(packet, seq=i))
    state = command("stats")
    first = state["clients"][0]
    assert first["dropped"] == 2 and first["ack"] == 11 and state["rooms"] == 2
    assert not any(p["lease"] in str(state) for p in parties)
    command("link", index=0, offline=True)
    query(base, "__room/1", 204, dict(packet, seq=12))
    command("link", index=0, offline=False)
    query(base, "__room/1", 200, dict(packet, seq=13))
    command("configure", settings=dict(lag=800, jitter=0, loss=0))
    with ThreadPoolExecutor(1) as pool:
        pending = pool.submit(query, base, "__room/1", 410, dict(packet, seq=14))
        deadline = time.monotonic() + 2
        while command("stats")["clients"][0]["delay"] != 800:
            assert time.monotonic() < deadline
            time.sleep(.002)
        assert command("stop") == {"closed": True}
        pending.result(timeout=2)
    query(base, "__room/1", 404, join)
    query(base, "index.html", 404)
    normal = runtime(server, 7)["url"]
    assert b"__room" not in query(normal, "network.js", 200)
    query(normal, "__room/1", 404, join)
    runtime(server, 7, config)
    try:
        command("stop")
    except Busy:
        return
    raise AssertionError("a stale session stopped the new game")


with tempfile.TemporaryDirectory() as tmp:
    web = Path(tmp) / "build/web"
    web.mkdir(parents=True)
    for path in ("network.js", "index.html"):
        (web / path).write_bytes((root / "portable/web" / path).read_bytes())
    jobs = SimpleNamespace(lock=Lock(), job=dict(target="preview", state="done", id=7))
    project = SimpleNamespace(root=Path(tmp), jobs=jobs)
    host = SimpleNamespace(project=project, host="127.0.0.1:4000")
    try:
        exercise(host)
    finally:
        close(host)
    print("Isolated multiplayer preview, delay cancellation and return to single player OK")
