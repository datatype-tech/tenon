"""Bounded server rewind for the signal yard's independent movement and shared objective."""

HOLD = 9
WINDOW = 6


def signal(player):
    """Return the current contribution to the two discs using integer millimetres."""
    if not player.buttons & 1:
        return 0
    for bit, x in ((1, -4000), (2, 4000)):
        if (player.x - x) ** 2 + (player.z - 1500) ** 2 <= 1800 ** 2:
            return bit
    return 0


def combined(frame):
    mask = 0
    for _, _, bits in frame.values():
        mask |= bits
    return mask


class History:
    """Store post-input poses for mutable ticks. Older results are final."""

    mode = "rollback"

    def __init__(self):
        self.frames = {}
        self.first = -1
        self.mask = 0

    def commit(self, step, poses):
        if self.first < 0 and combined(poses) == 3:
            self.first = step

    def sample(self, room, tick):
        """Joining or leaving affects the current tick, never earlier ticks."""
        cutoff = tick - WINDOW
        while self.frames and next(iter(self.frames)) < cutoff:
            step = next(iter(self.frames))
            old = self.frames.pop(step)
            self.commit(step, old)
        current = {p.id: (p.x, p.z, signal(p)) for p in room.values()}
        self.frames[tick] = current
        self.mask = combined(current)

    def advance(self, room, previous, tick):
        """All motion and buttons stop by HOLD, even after a long pause."""
        for step in range(previous + 1, min(tick, previous + HOLD) + 1):
            for player in room.values():
                player.advance(step - 1, step)
            self.sample(room, step)
        for step in range(max(previous + HOLD + 1, tick - WINDOW), tick + 1):
            self.sample(room, step)

    def restore(self, player, requested, tick):
        """Never predate spawn, a newer sequence's predecessor, or the mutable window."""
        step = min(tick, max(tick - WINDOW, requested, player.applied))
        player.x, player.z, _ = self.frames[step][player.id]
        return step

    def replay(self, player, tick):
        """Each player's trajectory is independent. Rebuild only their contribution."""
        for step in range(player.applied, tick + 1):
            if step > player.applied:
                player.advance(step - 1, step)
            self.frames[step][player.id] = player.x, player.z, signal(player)
