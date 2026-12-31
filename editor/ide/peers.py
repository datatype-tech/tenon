"""One private authoritative room server per local multiplayer preview."""
from dataclasses import dataclass
import json
import random
import secrets
import threading
import time

from network.rooms import RATE, Rejected, Rooms, number


@dataclass
class Link:
    sent: int = 0
    dropped: int = 0
    inputs: int = 0
    fraction: int = 0
    player: int = 0
    offline: bool = False
    delay: int = 0
    room: str = ""

    def simulate(self, data, settings, rng):
        """Apply configured round-trip delay and deterministic input loss per client."""
        self.sent += 1
        lag, jitter, loss = settings
        self.delay = max(0, lag + rng.randint(-jitter, jitter))
        drop = self.offline
        if data.get("op") == "input":
            self.inputs += 1
            self.fraction += loss
            if self.fraction >= 100:
                self.fraction -= 100
                drop = True
        self.dropped += int(drop)
        return self.delay / 2000, drop

    def summary(self, rooms):
        """Never return leases, message bodies or browser connection details."""
        group = rooms.groups.get(self.room, {})
        p = next((p for p in group.values() if p.id == self.player), None)
        result = dict(online=bool(p), offline=self.offline, sent=self.sent, inputs=self.inputs,
                      dropped=self.dropped, delay=self.delay, room=self.room)
        if p:
            obj = rooms.beacons.get(self.room)
            result.update(player=p.id, ack=p.seq, x=p.x, z=p.z, buttons=p.buttons,
                          age=rooms.tick - p.tick, count=len(group), mode=rooms.matches.active[self.room].mode,
                          linked=getattr(obj, "first", -1), mask=getattr(obj, "mask", 0),
                          score=getattr(obj, "scores", {}).get(p.id, 0))
        return result


class Peers:
    def __init__(self, settings):
        if not isinstance(settings, dict):
            raise ValueError("需要多人试玩设置")
        self.links = [Link(fraction=i * 23) for i in range(number(settings, "clients", 2, 4))]
        self.token = secrets.token_urlsafe(18)
        self.rooms = Rooms()
        self.lock = threading.Lock()
        self.stopped = threading.Event()
        self.start = time.monotonic()
        self.random = [random.Random(87 + i) for i in range(len(self.links))]
        self.configure(settings)

    def configure(self, settings):
        if not isinstance(settings, dict):
            raise ValueError("需要网络模拟参数")
        values = (number(settings, "lag", 0, 800), number(settings, "jitter", 0, 200),
                  number(settings, "loss", 0, 30))
        with self.lock:
            self.settings = values

    def tick(self):
        return int((time.monotonic() - self.start) * RATE)

    def close(self):
        self.stopped.set()
        self.rooms.close()

    def request(self, index, data):
        if not isinstance(data, dict) or not 0 <= index < len(self.links):
            raise Rejected(400, "invalid client or packet")
        link = self.links[index]
        with self.lock:
            delay, drop = link.simulate(data, self.settings, self.random[index])
        if self.stopped.wait(delay):
            raise Rejected(410, "preview ended")
        reply = None if drop else self.rooms.exchange(data, self.tick())
        if reply:
            with self.lock:
                link.player = reply.get("you", 0)
                link.room = reply.get("room", data["room"])
        if self.stopped.wait(delay):
            raise Rejected(410, "preview ended")
        return reply

    def monitor(self, data):
        op = data.get("op")
        if op == "configure":
            self.configure(data.get("settings"))
        elif op == "link":
            index = number(data, "index", 0, len(self.links) - 1)
            if type(data.get("offline")) is not bool:
                raise ValueError("需要明确指定连接状态")
            with self.lock:
                self.links[index].offline = data["offline"]
        elif op != "stats":
            raise ValueError("未知的网络模拟操作")
        with self.lock, self.rooms.lock:
            self.rooms.advance(self.tick())
            return dict(tick=self.rooms.tick, rate=RATE, rooms=len(self.rooms.groups),
                        clients=[link.summary(self.rooms) for link in self.links])


def receive(handler, lab, index):
    """Keep room traffic on the sandbox's loopback origin, away from the editor API."""
    status = 200
    try:
        size = handler.headers.get("Content-Length", "")
        if handler.headers.get("Transfer-Encoding") or not size.isdigit() or len(size) > 5:
            raise Rejected(411, "expected a length")
        if not 1 <= int(size) <= 8192:
            raise Rejected(413, "message too large")
        raw = handler.rfile.read(int(size))
        data = lab.request(index, json.loads(raw.decode("utf-8")))
        if data is None:
            status = 204
    except Rejected as exc:
        status, data = exc.status, {"error": str(exc)}
    except (ValueError, RecursionError):
        status, data = 400, {"error": "invalid JSON"}
    payload = json.dumps(data, separators=(",", ":")).encode() if status != 204 else b""
    handler.send_response(status)
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Content-Type", "application/json")
    if status != 204:
        handler.send_header("Content-Length", str(len(payload)))
    if status >= 400:
        handler.close_connection = True
        handler.send_header("Connection", "close")
    handler.end_headers()
    handler.wfile.write(payload)
