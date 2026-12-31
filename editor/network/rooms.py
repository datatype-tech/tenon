"""A small authoritative movement service. Clients submit controls, never poses."""
import re
import secrets
import threading

from network.room_history import WINDOW, History
from network.room_players import RATE, LIMIT, MAX_ROOMS, MAX_PLAYERS, EXPIRE, HOLD, Rejected, number, Player, Beacons
from network.room_tags import Tags
from network.matchmaking import MatchBook


class Rooms:
    def __init__(self, record=None):
        self.lock = threading.Lock()
        self.tick = 0
        self.serial = 0
        self.groups = {}
        self.beacons = {}
        self.matches = MatchBook(record)
        self.closed = False

    def retire(self, name, tick, reason):
        del self.groups[name]
        self.matches.finish(name, tick, self.beacons.pop(name, None), reason)

    def close(self):
        with self.lock:
            self.closed = True
            for name in list(self.groups):
                self.retire(name, self.tick, "shutdown")

    def advance(self, tick):
        if tick <= self.tick:
            return
        for name, room in list(self.groups.items()):
            previous = self.tick
            objective = self.beacons.get(name)
            if isinstance(objective, History):
                objective.advance(room, previous, tick)
                previous = tick
            elif objective:
                # A visit can start and end between consecutive requests.
                # Past HOLD steps all current controls have expired.
                for step in range(previous + 1, min(tick, previous + HOLD) + 1):
                    for player in room.values():
                        player.advance(step - 1, step)
                    objective.sample(room, step)
                    previous = step
            before = len(room)
            for key, player in list(room.items()):
                if tick - player.tick >= EXPIRE:
                    del room[key]
                elif previous < tick:
                    player.advance(previous, tick)
            if not room:
                self.retire(name, tick, "expired")
            elif len(room) != before and objective:
                objective.sample(room, tick)
        self.tick = tick

    def exchange(self, data, tick):
        if not isinstance(data, dict) or number(data, "v", 1, 1) != 1:
            raise Rejected(400, "expected protocol version 1")
        name, op = data.get("room"), data.get("op")
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", name):
            raise Rejected(400, "invalid room")
        if op not in ("join", "match", "input", "leave"):
            raise Rejected(400, "unknown operation")
        with self.lock:
            if self.closed:
                raise Rejected(503, "server closing")
            self.advance(tick)
            group = self.groups.get(name)
            if op in ("join", "match"):
                name, match = self.matches.open(self, name, op, data)
                mode = match.mode
                group = self.groups.setdefault(name, {})
                if mode != "free" and name not in self.beacons:
                    self.beacons[name] = {"rollback": History, "tag": Tags, "beacons": Beacons}[mode]()
                self.serial += 1
                key = secrets.token_urlsafe(18)
                # Use stable player IDs. An old acknowledgement can never
                # move a new player that joined after a disconnect.
                spawn = next(i for i in range(MAX_PLAYERS)
                             if all(p.id % MAX_PLAYERS != i for p in group.values()))
                player = Player(self.serial * MAX_PLAYERS + spawn, self.tick,
                                (spawn % 4) * 2000 - 3000, (spawn // 4) * 2400 - 1200, self.tick)
                group[key] = player
                match.joined(len(group))
            else:
                key = data.get("lease")
                if not group or not isinstance(key, str) or key not in group:
                    raise Rejected(410, "player has left")
                if op == "leave":
                    del group[key]
                    if not group:
                        self.retire(name, self.tick, "left")
                    elif name in self.beacons:
                        self.beacons[name].sample(group, self.tick)
                    return {"v": 1, "left": True}
                player = group[key]
                objective = self.beacons.get(name)
                player.controls(data, self.tick, objective if isinstance(objective, History) else None)
            reply = {"v": 1, "tick": self.tick, "rate": RATE, "you": player.id,
                     "players": [[p.id, p.seq, p.x, p.z, p.buttons] for p in group.values()]}
            if name in self.beacons:
                objective = self.beacons[name]
                objective.sample(group, self.tick)
                reply["beacons"] = [objective.mask, objective.first]
                if isinstance(objective, History):
                    reply["rollback"] = [WINDOW, player.applied, max(-1, self.tick - WINDOW - 1)]
                if isinstance(objective, Tags):
                    reply["tag"] = objective.snapshot(group, player.id)
            if op in ("join", "match"):
                reply["lease"] = key
            if op == "match":
                reply.update(room=name, seats=match.seats, pool=match.pool, mode=match.mode)
            return reply
