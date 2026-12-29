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


@dataclass
class Beacons:
    mask: int = 0
    first: int = -1

    def sample(self, room, tick):
        # All positions and distances are integer millimetres. Only the
        # server can publish the first step with two simultaneous signals.
        mask = 0
        for player in room.values():
            if player.buttons & 1:
                for bit, x in ((1, -4000), (2, 4000)):
                    if (player.x - x) ** 2 + (player.z - 1500) ** 2 <= 1800 ** 2:
                        mask |= bit
        self.mask = mask
        if mask == 3 and self.first < 0:
            self.first = tick


class Rooms:
    def __init__(self):
        self.lock = threading.Lock()
        self.tick = 0
        self.serial = 0
        self.groups = {}
        self.beacons = {}

    def advance(self, tick):
        if tick <= self.tick:
            return
        for name, room in list(self.groups.items()):
            previous = self.tick
            objective = self.beacons.get(name)
            if objective:
                # A visit can start and end between consecutive requests.
                # Past HOLD steps all current controls have expired.
                for step in range(previous + 1, min(tick, previous + HOLD) + 1):
                    for player in room.values():
                        player.advance(step - 1, step)
                    objective.sample(room, step)
                    previous = step
            for key, player in list(room.items()):
                if tick - player.tick >= EXPIRE:
                    del room[key]
                elif previous < tick:
                    player.advance(previous, tick)
            if not room:
                del self.groups[name]
                self.beacons.pop(name, None)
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
                mode = data.get("mode", "free")
                if mode not in ("free", "beacons"):
                    raise Rejected(400, "unknown room mode")
                if group is not None and (mode == "beacons") != (name in self.beacons):
                    raise Rejected(409, "room mode mismatch")
                if group is None and len(self.groups) >= MAX_ROOMS:
                    raise Rejected(503, "room limit")
                group = self.groups.setdefault(name, {})
                if mode == "beacons":
                    self.beacons.setdefault(name, Beacons())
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
                        self.beacons.pop(name, None)
                    elif name in self.beacons:
                        self.beacons[name].sample(group, self.tick)
                    return {"v": 1, "left": True}
                player = group[key]
                player.controls(data, self.tick)
            reply = {"v": 1, "tick": self.tick, "rate": RATE, "you": player.id,
                     "players": [[p.id, p.seq, p.x, p.z, p.buttons] for p in group.values()]}
            if name in self.beacons:
                objective = self.beacons[name]
                objective.sample(group, self.tick)
                reply["beacons"] = [objective.mask, objective.first]
            if op == "join":
                reply["lease"] = key
            return reply
