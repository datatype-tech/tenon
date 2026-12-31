"""Match peers under contention. Verify the offline archive across process restarts."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import http.client
import json
from pathlib import Path
import signal
import sqlite3
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "editor"))
from network.rooms import Rooms, MAX_ROOMS, EXPIRE, Rejected
from network.room_archive import Archive, report
from network.room_report import page

app = sys.argv[1]
join = dict(v=1, room="east", op="match", mode="tag", seats=4)


def leave(member):
    return dict(v=1, op="leave", room=member["room"], lease=member["lease"])


def refuse(server, code, request):
    try:
        server.exchange(request, server.tick)
    except Rejected as err:
        assert err.status == code
    else:
        raise AssertionError("unexpected acceptance")


def matchmaking():
    rounds = []
    server = Rooms(rounds.append)
    for bad in (True, -1, 0, 1, 2.5, None, 9, "2", []):
        refuse(server, 400, dict(join, seats=bad))
    assert not server.matches.active
    server.exchange(dict(join, op="join", room="quick_1"), 0)
    with ThreadPoolExecutor(max_workers=16) as pool:
        users = list(pool.map(lambda i: server.exchange(join, i), range(64)))
    assigned = {p["room"] for p in users}
    assert len(assigned) == 16 and "quick_1" not in assigned
    assert all(len(server.groups[k]) == 4 for k in assigned)
    assert all(p["mode"] == "tag" and p["pool"] == "east" for p in users)
    first = users[0]
    refuse(server, 409, dict(join, op="join", room=first["room"]))
    server.exchange(leave(first), 64)
    for change in ({"mode": "free"}, {"room": "west"}, {"seats": 2}):
        assert server.exchange(dict(join, **change), 64)["room"] not in assigned
    replacement = server.exchange(join, 65)
    assert replacement["room"] == first["room"] and replacement["you"] != first["you"]
    while len(server.groups) < MAX_ROOMS:
        server.exchange(dict(join, op="join", room=f"p{len(server.groups)}"), 66)
    refuse(server, 503, dict(join, room="full"))
    server.exchange(leave(replacement), 67)
    assert server.exchange(join, 67)["room"] == first["room"]
    server.advance(67 + EXPIRE)
    assert len(rounds) == MAX_ROOMS and all(row["reason"] == "expired" for row in rounds)
    assert not server.groups and not server.matches.active and not server.beacons
    server.close()
    refuse(server, 503, join)


def scoring(file):
    archive = Archive(file)
    server = Rooms(archive.append)
    try:
        req = dict(join, mode="beacons", seats=3)
        a, b = (server.exchange(req, 10) for _ in range(2))
        for member, x in ((a, -4000), (b, 4000)):
            actor = server.groups[a["room"]][member["lease"]]
            actor.x, actor.z = x, 1500
            server.exchange(dict(leave(member), op="input", seq=1, x=0, z=0, buttons=1), 14)
        assert server.exchange(req, 14)["room"] != a["room"]
        for member in (a, b):
            server.exchange(leave(member), 15)
        u, v = (server.exchange(join, 15) for _ in range(2))
        controls = dict(leave(u), op="input", seq=1, x=0, z=0, buttons=0, at=15, tag=[15, 1000, 0])
        server.exchange(controls, 15)
        server.advance(30)
        server.exchange(leave(u), 30)
        server.exchange(leave(v), 30)
        server.close()
    finally:
        archive.close()
    data = report(file, 20)
    assert data["totals"] == dict(rounds=3, joins=5, peak=2, wins=1, tags=1, best=4), data
    assert b"lease" not in file.read_bytes() and u["lease"].encode() not in file.read_bytes()
    assert all(r["reason"] in ("shutdown", "left") for r in data["rows"])
    data["rows"][0]["pool"] = "<script>"
    assert "<script>" not in page(data)


def sessions(file):
    proc = subprocess.Popen([app, "room", "--records", file, "--port", "0"],
                            stdout=subprocess.PIPE, text=True, start_new_session=True)
    try:
        base = proc.stdout.readline().split()[-1].split("/")[2]
        with closing(http.client.HTTPConnection(base, timeout=3)) as channel:
            for _ in range(3):
                channel.request("POST", "/room", json.dumps(dict(join, room="west", seats=2)))
                result = channel.getresponse()
                assert result.status == 200
                assert json.load(result)["pool"] == "west"
    finally:
        if proc.poll() is None:
            import os
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=10)


def history(*args, code=0):
    proc = subprocess.run([app, "room", "history", *args], capture_output=True, timeout=10)
    assert proc.returncode == code, (proc.returncode, proc.stdout, proc.stderr)
    return proc.stdout


with tempfile.TemporaryDirectory(prefix="tenon-results-") as tmp:
    folder = Path(tmp)
    db = folder / "对局 #1.sqlite"
    html = folder / "对局.html"
    matchmaking()
    scoring(db)
    sessions(db)
    sessions(db)
    totals = json.loads(history(db, "--json", "--pool", "west", "--limit", "1"))
    assert len(totals["rows"]) == 1 and totals["totals"]["rounds"] == 4
    assert totals["totals"]["joins"] == 6
    assert json.loads(history(db, "--json"))["totals"]["rounds"] == 7
    history(db, "-o", html)
    assert "信标达成" in html.read_text() and "west" in html.read_text()
    history(db, "-o", html, code=2)
    history(db, "--limit", "0", code=2)
    history(folder / "absent", code=2)
    assert not (folder / "absent").exists()
    foreign = folder / "another.sqlite"
    with closing(sqlite3.connect(foreign)) as db:
        db.execute("CREATE TABLE existing (x INTEGER)")
    before = foreign.read_bytes()
    history(foreign, code=2)
    try:
        Archive(foreign)
    except ValueError:
        pass
    else:
        raise AssertionError("must not rewrite other databases")
    assert foreign.read_bytes() == before
    print("64 concurrent joins, objectives, disconnects, archive shutdown, restart and report OK")
