"""Authoritative player input and beacon rules."""
from dataclasses import dataclass
import math

from network.room_history import HOLD, signal
from network.room_tags import Tags, aim

RATE = 30
LIMIT = 12000  # millimetres
MAX_ROOMS, MAX_PLAYERS = 32, 8
EXPIRE = 300  # steps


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
    applied: int
    vx: int = 0
    vz: int = 0
    buttons: int = 0
    seq: int = 0

    def controls(self, data, tick, history):
        sequence = number(data, "seq", 1, 2147483647)
        x, z = number(data, "x", -1000, 1000), number(data, "z", -1000, 1000)
        buttons = number(data, "buttons", 0, 65535)
        stamp = number(data, "at", 0, 2147483647) if history else tick
        sample = None
        if "tag" in data:
            if not isinstance(history, Tags):
                raise Rejected(400, "tag requires a tag room")
            try:
                sample = aim(data["tag"])
            except ValueError as exc:
                raise Rejected(400, str(exc)) from exc
        if sequence <= self.seq:
            return
        self.applied = history.restore(self, stamp, tick) if history else tick
        scale = 140 / max(1000, math.hypot(x, z))
        self.vx, self.vz = round(x * scale), round(z * scale)
        self.tick, self.buttons, self.seq = tick, buttons, sequence
        if history:
            history.replay(self, tick)
            if sample:
                history.queue(self, sample)

    def advance(self, previous, tick):
        # Integrate only the time covered by the last input. No catch-up
        # burst following a loss of connectivity or a suspended browser.
        steps = max(0, min(tick, self.applied + HOLD) - previous)
        self.x = max(-LIMIT, min(LIMIT, self.x + steps * self.vx))
        self.z = max(-LIMIT, min(LIMIT, self.z + steps * self.vz))
        if tick >= self.applied + HOLD:
            self.vx = self.vz = self.buttons = 0


@dataclass
class Beacons:
    mode = "beacons"
    mask: int = 0
    first: int = -1

    def sample(self, room, tick):
        # All positions and distances are integer millimetres. Only the
        # server can publish the first step with two simultaneous signals.
        mask = 0
        for player in room.values():
            mask |= signal(player)
        self.mask = mask
        if mask == 3 and self.first < 0:
            self.first = tick
