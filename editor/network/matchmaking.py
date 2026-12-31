"""Fill compatible open groups first and retain only aggregate round statistics."""
from dataclasses import dataclass, field
from datetime import datetime, timezone

from network.room_players import MAX_PLAYERS, MAX_ROOMS, Rejected, number


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass
class Match:
    pool: str
    mode: str
    seats: int
    start: int
    opened: str = field(default_factory=timestamp)
    joins: int = 0
    peak: int = 0

    def joined(self, count):
        self.joins += 1
        self.peak = max(count, self.peak)

    def summary(self, end, objective, reason):
        first = getattr(objective, "first", -1)
        return dict(opened=self.opened, pool=self.pool, mode=self.mode, seats=self.seats,
                    joins=self.joins, peak=self.peak, ticks=max(0, end - self.start),
                    linked=first - self.start if first >= 0 else None,
                    tags=getattr(objective, "hits", 0), reason=reason)


class MatchBook:
    """All operations run under the game lock. Group selection and joining are atomic."""

    def __init__(self, record):
        self.record = record
        self.active = {}
        self.next_id = 0

    def select(self, groups, objectives, pool, mode, seats):
        selected, most = None, -1
        for name, current in self.active.items():
            if (current.pool, current.mode, current.seats) != (pool, mode, seats):
                continue
            if getattr(objectives.get(name), "first", -1) >= 0:
                continue
            count = len(groups[name])
            if most < count < seats:
                selected, most = name, count
        if selected:
            return selected
        while True:
            self.next_id += 1
            candidate = f"quick_{self.next_id:x}"
            if candidate not in groups:
                return candidate

    def open(self, rooms, name, op, data):
        mode = data.get("mode", "free")
        if mode not in ("free", "beacons", "rollback", "tag"):
            raise Rejected(400, "unknown room mode")
        pool, seats = "", MAX_PLAYERS
        if op == "match":
            pool = name
            seats = number(data, "seats", 2, MAX_PLAYERS)
            name = self.select(rooms.groups, rooms.beacons, pool, mode, seats)
        match = self.active.get(name)
        if match is None:
            if len(rooms.groups) >= MAX_ROOMS:
                raise Rejected(503, "room limit")
            match = self.active[name] = Match(pool, mode, seats, rooms.tick)
        elif match.mode != mode or match.pool != pool:
            raise Rejected(409, "room mode mismatch")
        elif len(rooms.groups[name]) >= seats:
            raise Rejected(409, "room full")
        return name, match

    def finish(self, name, end, objective, reason):
        match = self.active.pop(name)
        if self.record:
            self.record(match.summary(end, objective, reason))
