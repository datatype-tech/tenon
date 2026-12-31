"""The same observed input yields the same tag after late movement is replayed."""
from decimal import Decimal
import random

from network.room_tags import compare, nearest
from network.rooms import Rooms


def geometry():
    def aim(dx, dz, *points):
        poses = {index: (*point, 0) for index, point in enumerate(points, 2)}
        poses[1] = (0, 0, 0)
        return nearest(poses, 1, dx, dz)

    assert aim(1, 0, (1800, 0), (2100, 0)) == 2
    assert aim(1, 0, (1000, 420), (1100, 0)) == 3
    assert aim(1, 0, (1000, 421), (-800, 0)) == 0
    assert aim(1, 0, (12420, 0)) == 2 and aim(1000, 0, (12421, 0)) == 0
    assert aim(3, 4, (7452, 9936)) == 2 and aim(3, 4, (7452, 9937)) == 0
    assert aim(1, 1, (-23, -11)) == 2 and aim(-1, -1, (800, 800)) == 0
    assert nearest({8: (1, 0, 0)}, 1, 5, 1) == 0
    assert nearest({8: (900, 30, 0), 3: (900, -30, 0), 1: (0, 0, 0)}, 1, 1, 0) == 3
    # Different discriminants can produce equal distances or differ by less than one mm.
    for k in [1, 10, 1000]:
        assert aim(k, 0, (1000, 10), (1000, 9)) == 3
        assert aim(k, 0, (580, 420), (1000, 0)) == 2
    rng = random.Random(761)
    for _ in range(1200):
        a, b, x, y = (rng.randrange(1000000) for _ in range(4))
        expected = a - Decimal(x).sqrt() - (b - Decimal(y).sqrt())
        order = compare((a, x), (b, y))
        assert (order < 0) == (expected < 0) and (order > 0) == (expected > 0)


def tagging(rejected):
    geometry()
    hello = dict(v=1, room="tag", mode="tag", op="join")
    for order in ("stationary", "before", "after"):
        host = Rooms()
        a = host.exchange(hello, 0)
        b = host.exchange(hello, 0)
        event = dict(hello, op="input", lease=a["lease"], buttons=0, seq=1, x=0, z=0, at=6)
        dodge = dict(event, lease=b["lease"], at=0, z=1000)
        strike = dict(event, tag=[6, 1, 0])
        if order == "before":
            host.exchange(dodge, 6)
        sent = host.exchange(strike, 6)
        if order == "after":
            host.exchange(dodge, 6)
        assert sent["tag"]["issued"] == [1, 6]
        assert host.exchange(dict(strike, tag=[6, -1, 0]), 12)["tag"]["result"] == [0, -1, 0]
        settled = host.exchange(dict(event, seq=2, at=13), 13)
        hit = int(order == "stationary")
        assert settled["tag"]["result"] == [1, 6, hit * b["you"]]
        assert settled["tag"]["scores"] == [hit, 0]
        host.exchange(dict(dodge, seq=2, at=0), 15)
        assert host.exchange(event, 16)["tag"] == settled["tag"]

    host = Rooms()
    a = host.exchange(hello, 0)
    b = host.exchange(hello, 0)
    c = host.exchange(hello, 0)
    event = dict(hello, op="input", lease=a["lease"], at=10, x=0, z=0, buttons=0, seq=1)
    for invalid in ([], False, None, 1, "tag", [6, 1], [6, 0, 0], [False, 1, 0], [-1, 1, 0],
                    [10, "0", 1], [1, 8, -1001], [10, 1, 0, c["you"]]):
        with rejected(400):
            host.exchange(dict(event, tag=invalid), 10)
    assert host.groups["tag"][a["lease"]].seq == 0
    for n, at in enumerate((2, 11, 6, 10), 1):
        result = host.exchange(dict(event, seq=n, tag=[at, 1000, 0]), 10)
        assert result["tag"]["issued"] == ([0, -1] if n < 3 else [3, 6])
    host.exchange(dict(event, lease=b["lease"], op="leave"), 11)
    reply = host.exchange(dict(event, seq=5, tag=[17, 1, 0]), 17)
    assert reply["tag"] == {"scores": [1, 0], "issued": [3, 6], "result": [3, 6, b["you"]]}
    assert host.exchange(dict(event, seq=6, tag=[18, 1, 0]), 21)["tag"]["issued"] == [6, 18]
    moved = host.exchange(dict(event, seq=7, at=31), 31)
    assert moved["tag"]["result"] == [6, 18, c["you"]] and moved["tag"]["scores"] == [2, 0]
    host.exchange(dict(event, seq=8, tag=[31, 1, 0]), 31)
    host.exchange(dict(event, op="leave"), 32)
    history = host.beacons["tag"]
    assert not any([history.scores, history.pending, history.results, history.issued])
    for mode in ("free", "rollback", "beacons"):
        d = host.exchange(dict(hello, room=mode, mode=mode), 33)
        with rejected(400):
            host.exchange(dict(event, room=mode, lease=d["lease"], tag=[33, 1, 0]), 33)
