"""Authoritative tag scoring over immutable movement history, in integer millimetres."""
from network.room_history import History

RADIUS = 420
REACH = 12000
COOLDOWN = 12


def aim(value):
    """The client supplies one observed tick and an aim vector. It never selects a recipient."""
    if (not isinstance(value, list) or len(value) != 3 or any(type(v) is not int for v in value)
            or not 0 <= value[0] <= 2147483647 or not 1 <= max(abs(value[1]), abs(value[2])) <= 1000):
        raise ValueError("invalid tag sample")
    return value


def compare(first, second):
    """Compare a - sqrt(x) with b - sqrt(y) exactly, without rounding off near ties."""
    a, x = first
    b, y = second
    if a < b:
        return -compare(second, first)
    gap = a - b
    residual = x - y - gap * gap
    if residual < 0:
        return 1
    return 4 * gap * gap * y - residual * residual


def nearest(poses, sender, dx, dz):
    """Choose the first player disc intersected by the finite ray. Resolve ties by stable ID."""
    if sender not in poses:
        return 0
    x, z, _ = poses[sender]
    norm = dx * dx + dz * dz
    best = None
    for key, (other_x, other_z, _) in poses.items():
        if key == sender:
            continue
        u, v = other_x - x, other_z - z
        along = u * dx + v * dz
        discriminant = RADIUS * RADIUS * norm - (u * dz - v * dx) ** 2
        if u * u + v * v <= RADIUS * RADIUS:
            distance = (0, 0)
        elif along <= 0 or discriminant < 0:
            continue
        else:
            distance = (along, discriminant)
            if along * along > REACH * REACH * norm:
                # A centre beyond the endpoint must be within one radius of it.
                excess = u * u + v * v + REACH * REACH - RADIUS * RADIUS
                if excess * excess * norm > 4 * REACH * REACH * along * along:
                    continue
        order = compare(distance, best[0]) if best else -1
        if order < 0 or order == 0 and key < best[1]:
            best = (distance, key)
    return best[1] if best else 0


class Tags(History):
    """Accept at most one pending tag per active player. Never score an editable frame."""

    mode = "tag"

    def __init__(self):
        super().__init__()
        self.pending = {}
        self.issued = {}
        self.results = {}
        self.scores = {}
        self.hits = 0

    def sample(self, room, tick):
        active = {player.id for player in room.values()}
        for table in (self.pending, self.issued, self.results, self.scores):
            for key in table.keys() - active:
                del table[key]
        super().sample(room, tick)

    def queue(self, player, sample):
        at, dx, dz = sample
        key = player.id
        if key not in self.frames.get(at, {}) or key in self.pending:
            return
        if key in self.issued and at < self.issued[key][1] + COOLDOWN:
            return
        self.issued[key] = [player.seq, at]
        self.pending[key] = (player.seq, at, dx, dz)

    def commit(self, step, poses):
        super().commit(step, poses)
        for key, (seq, at, dx, dz) in tuple(self.pending.items()):
            if at != step:
                continue
            recipient = nearest(poses, key, dx, dz)
            self.results[key] = [seq, at, recipient]
            if recipient:
                self.hits += 1
                self.scores[key] = self.scores.get(key, 0) + 1
            del self.pending[key]

    def snapshot(self, room, key):
        return {"scores": [self.scores.get(p.id, 0) for p in room.values()],
                "issued": self.issued.get(key, [0, -1]), "result": self.results.get(key, [0, -1, 0])}
