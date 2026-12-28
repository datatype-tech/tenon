"""A small authoritative movement service. Clients submit controls, never poses."""
from dataclasses import dataclass
import math
import re
import secrets
import threading

RATE = 30
LIMIT = 12000  # millimetres
MAX_ROOMS, MAX_PLAYERS = 32, 8
HOLD, EXPIRE = 9, 300  # steps


class Rejected(ValueError):
    def __init__(self, status, reason):
        super().__init__(reason)
        self.status = status


def number(document, key, low, high):
    n = document.get(key)
    if type(n) is not int or not low <= n <= high:
        raise Rejected(400, f"invalid {key}")
    return n


@dataclass
class Player:
    id: int
    tick: int
    x: int
    z: int
    vx: int = 0
    vz: int = 0
    buttons: int = 0
    seq: int = 0

    def controls(self, data, tick):
        sequence = number(data, "seq", 1, 2147483647)
        x, z = number(data, "x", -1000, 1000), number(data, "z", -1000, 1000)
        buttons = number(data, "buttons", 0, 65535)
        if sequence <= self.seq:
            return
        scale = 140 / max(1000, math.hypot(x, z))
        self.vx, self.vz = round(x * scale), round(z * scale)
        self.tick, self.buttons, self.seq = tick, buttons, sequence

    def advance(self, previous, tick):
        # Integrate only the time covered by the last input. No catch-up
        # burst following a loss of connectivity or a suspended browser.
        steps = max(0, min(tick, self.tick + HOLD) - previous)
        self.x = max(-LIMIT, min(LIMIT, self.x + steps * self.vx))
        self.z = max(-LIMIT, min(LIMIT, self.z + steps * self.vz))
        if tick >= self.tick + HOLD:
            self.vx = self.vz = self.buttons = 0


class Rooms:
    def __init__(self):
        self.lock = threading.Lock()
        self.tick = 0
        self.serial = 0
        self.groups = {}

    def advance(self, tick):
        if tick <= self.tick:
            return
        for name, room in list(self.groups.items()):
            for key, player in list(room.items()):
                if tick - player.tick >= EXPIRE:
                    del room[key]
                else:
                    player.advance(self.tick, tick)
            if not room:
                del self.groups[name]
        self.tick = tick

    def exchange(self, data, tick):
        if not isinstance(data, dict) or number(data, "v", 1, 1) != 1:
            raise Rejected(400, "expected protocol version 1")
        name, op = data.get("room"), data.get("op")
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", name):
            raise Rejected(400, "invalid room")
        if op not in ("join", "input", "leave"):
            raise Rejected(400, "unknown operation")
        with self.lock:
            self.advance(tick)
            group = self.groups.get(name)
            if op == "join":
                if group is None and len(self.groups) >= MAX_ROOMS:
                    raise Rejected(503, "room limit")
                group = self.groups.setdefault(name, {})
                if len(group) >= MAX_PLAYERS:
                    raise Rejected(409, "room full")
                self.serial += 1
                key = secrets.token_urlsafe(18)
                # Use stable player IDs. An old acknowledgement can never
                # move a new player that joined after a disconnect.
                spawn = next(i for i in range(MAX_PLAYERS)
                             if all(p.id % MAX_PLAYERS != i for p in group.values()))
                player = Player(self.serial * MAX_PLAYERS + spawn, self.tick,
                                (spawn % 4) * 2000 - 3000, (spawn // 4) * 2400 - 1200)
                group[key] = player
            else:
                key = data.get("lease")
                if not group or not isinstance(key, str) or key not in group:
                    raise Rejected(410, "player has left")
                if op == "leave":
                    del group[key]
                    if not group:
                        del self.groups[name]
                    return {"v": 1, "left": True}
                player = group[key]
                player.controls(data, self.tick)
            reply = {"v": 1, "tick": self.tick, "rate": RATE, "you": player.id,
                     "players": [[p.id, p.seq, p.x, p.z, p.buttons] for p in group.values()]}
            if op == "join":
                reply["lease"] = key
            return reply
