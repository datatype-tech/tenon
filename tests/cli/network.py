"""Real loopback sockets plus deterministic, tick-driven checks of the room model."""
from contextlib import contextmanager
import ctypes as C
import http.client
import http.server
import json
import os
import resource
import tempfile
from pathlib import Path
import signal
import subprocess
import sys
import threading
import time

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "editor"))
from beacons import objectives
from rollback import rewind
from tagging import tagging
from network.rooms import EXPIRE, HOLD, MAX_PLAYERS, MAX_ROOMS, Rejected, Rooms

app, bid, library = sys.argv[1:]


@contextmanager
def rejected(status):
    try:
        yield
    except Rejected as exc:
        assert exc.status == status, exc
    else:
        raise AssertionError("server accepted invalid data")


def protocol():
    server = Rooms()
    hello = {"op": "join", "v": 1, "room": "play"}
    game = server.exchange(hello, 0)
    first, lease = game["you"], game["lease"]
    event = dict(hello, op="input", lease=lease, x=1000, z=0, seq=1, buttons=13)
    for update in ({"v": True}, {"buttons": False}, {"x": -1001}, {"room": "../"}, {"seq": 0}):
        with rejected(400):
            server.exchange(dict(event, **update), 0)
    with rejected(410):
        server.exchange(dict(event, lease=""), 0)
    state = server.exchange(event, 0)
    assert "lease" not in state and state["players"] == [[first, 1, -3000, -1200, 13]]
    state = server.exchange(dict(event, x=-1000), 3)
    assert state["players"][0][2] == -2580
    # A repeated message can't refresh the input deadline.
    state = server.exchange(event, 50)
    assert state["players"] == [[first, 1, -3000 + HOLD * 140, -1200, 0]]
    for seq in range(2, 32):
        state = server.exchange(dict(event, seq=seq), 50 + seq * 6)
    assert state["players"][0][2] == 12000
    for _ in range(MAX_PLAYERS - 1):
        server.exchange(hello, 236)
    with rejected(409):
        server.exchange(hello, 236)
    for i in range(MAX_ROOMS - 1):
        server.exchange(dict(hello, room=f"test_{i}"), 236)
    with rejected(503):
        server.exchange(dict(hello, room="new"), 236)
    with rejected(410):
        server.exchange(event, 236 + EXPIRE)
    assert not server.groups and server.exchange(hello, 600)["you"] != first


class Peer(http.server.BaseHTTPRequestHandler):
    started = threading.Event()

    def log_message(self, *args):
        pass

    def do_POST(self):
        content = self.rfile.read(int(self.headers["Content-Length"]))
        if content == b"delay":
            self.started.set()
            time.sleep(0.4)
        self.send_response(422 if content == b"invalid" else 200)
        self.end_headers()
        try:
            self.wfile.write({b"large": b"a" * 32769, b"bad": b"\xed\xa0\x80"}.get(content, content))
        except ConnectionError:
            pass


def channel():
    lib = C.CDLL(library)
    def func(name, restype, *args):
        fn = getattr(lib, "tenon_network_" + name)
        fn.restype, fn.argtypes = restype, args
        return fn
    handle = C.c_int64
    open_url = func("open", handle, C.c_char_p, C.c_int32)
    post = func("post", C.c_int32, handle, C.c_char_p)
    close = func("close", None, handle)
    poll = func("poll", C.c_int32, handle)
    read = func("next", C.c_int32, handle)
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Peer) as server:
        threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/msg".encode()
        for value in (b"ftp://local/", b"http://", b"https://net/ x", b"http://bad#url"):
            assert not open_url(value, 500)
        slots = [open_url(url, 2000) for _ in range(8)]
        assert all(slots) and len(set(slots)) == 8 and not open_url(url, 2000)
        h = slots.pop()
        assert poll(h) == 1 and not post(h, b"a" * 8193)
        def send(h, payload):
            assert post(h, payload)
            end = time.monotonic() + 3
            while poll(h) == 0 and time.monotonic() < end:
                time.sleep(.002)
            return poll(h)
        message = "码头 🚤"
        assert send(h, message.encode()) == 200
        assert [read(h) for _ in message] == list(map(ord, message)) and read(h) == 0
        assert send(h, b"bad") == 200 and read(h) == -1 and poll(h) == -4
        assert send(h, b"invalid") == 422 and send(h, b"large") == -3
        assert post(h, b"delay") and Peer.started.wait(1) and not post(h, b"second")
        close(h)
        other = open_url(url, 120)
        assert other and other != h and poll(h) == -5 and not post(h, b"stale")
        assert send(other, b"delay") == -2
        assert send(other, b"ok") == 200
        for k in slots + [other]:
            close(k)
        server.shutdown()


def bounded_client(url):
    def limit():
        _, hard = resource.getrlimit(resource.RLIMIT_DATA)
        cap = 64 << 20
        resource.setrlimit(resource.RLIMIT_DATA, (min(cap, hard) if hard >= 0 else cap, hard))

    with tempfile.TemporaryDirectory(prefix="tenon-network-") as tmp:
        game = Path(tmp) / "client"
        subprocess.run([bid, "build", "-O2", "--root", root, "--link", library,
                        root / "tests/bid/net_load.bid", "-o", game], check=True, timeout=80)
        result = subprocess.run([game, url], preexec_fn=limit, timeout=85)
        if result.returncode != 77:
            result.check_returncode()


def clients():
    proc = subprocess.Popen([app, "room", "--port", "0", "--origin", "http://127.0.0.1:8000"],
                            stdout=subprocess.PIPE, start_new_session=True, text=True)
    try:
        url = proc.stdout.readline().strip().split()[-1]
        assert url.startswith("http://127.0.0.1:")
        for status, origin, data in [(403, "http://127.0.0.1:8001", b"{}"), (400, "", b"{"),
                                     (413, "", b"x" * 8193), (200, "http://127.0.0.1:8000",
                                     json.dumps(dict(v=1, room="other", op="join")).encode())]:
            client = http.client.HTTPConnection(url.split("/")[2], timeout=3)
            client.request("POST", "/room", data, {"Origin": origin} if origin else {})
            reply = client.getresponse()
            assert reply.status == status, reply.read()
            if status == 200:
                assert reply.getheader("Access-Control-Allow-Origin") == origin
            client.close()
        subprocess.run([bid, "run", "-O2", "--root", root, "--link", library,
                        root / "tests/bid/network.bid", "--", url], check=True, timeout=85)
        bounded_client(url)
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=5)


protocol()
objectives(rejected)
rewind(rejected)
tagging(rejected)
channel()
clients()
