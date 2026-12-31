"""Check final and provisional signals and equivalence with in-order, no-delay movement."""
import random

from network.rooms import EXPIRE, HOLD, Rooms
from network.room_history import WINDOW


def travel():
    rng = random.Random(41490)
    late, live = Rooms(), Rooms()
    join = dict(op="join", room="lag", v=1)
    players = []
    events = []
    for index in range(5):
        a = live.exchange(join, 0)
        b = late.exchange(dict(join, mode="rollback"), 0)
        players.append((a["lease"], b["lease"]))
        delivery = 0
        for seq in range(1, 401):
            at = seq * 3
            delivery = max(delivery, at + rng.randrange(WINDOW + 1))
            events.append((delivery, seq, index, dict(join, op="input", seq=seq, at=at,
                                                     buttons=rng.randrange(4), x=rng.randint(-1000, 1000),
                                                     z=rng.randint(-1000, 1000))))
    expected = {}
    for _, _, i, body in events:
        expected.setdefault(body["at"], []).append(dict(body, lease=players[i][0]))
    pending = {}
    for when, _, i, body in sorted(events):
        pending.setdefault(when, []).append(dict(body, lease=players[i][1]))
    def poses():
        return [(p.id, p.x, p.z) for p in live.groups["lag"].values()]

    live_poses = {0: poses()}
    for tick in range(1, 1231):
        for command in expected.get(tick, []):
            live.exchange(command, tick)
        live.advance(tick)
        for command in pending.get(tick, []):
            result = late.exchange(command, tick)
            assert result["rollback"] == [WINDOW, command["at"], max(-1, tick - WINDOW - 1)]
        late.advance(tick)
        history = late.beacons["lag"].frames
        assert len(history) <= WINDOW + 1
        if tick >= WINDOW:
            live_tick = tick - WINDOW
            for p in live_poses.pop(live_tick):
                assert history[live_tick][p[0]][:2] == p[1:], (live_tick, p)
        live_poses[tick] = poses()
    late.advance(10000000)
    assert not late.groups and not late.beacons


def rewind(rejected):
    travel()
    server = Rooms()
    join = dict(op="join", room="signal", mode="rollback", v=1)
    a = server.exchange(join, 0)
    b = server.exchange(join, 0)
    assert a["rollback"] == [WINDOW, 0, -1]
    for mode in ("free", "beacons"):
        with rejected(409):
            server.exchange(dict(join, mode=mode), 0)
    actors = server.groups["signal"]
    for who, x in ((a, -4000), (b, 4000)):
        player = actors[who["lease"]]
        player.x, player.z = x, 1500
    server.advance(1)
    left = dict(join, lease=a["lease"], op="input", seq=1, x=0, z=0, buttons=1, at=1)
    right = dict(left, lease=b["lease"])
    with rejected(400):
        server.exchange(dict(left, at=False), 1)
    server.exchange(left, 1)
    assert server.exchange(dict(right, at=2), 4)["beacons"] == [3, -1]
    # A delayed release removes the whole overlap before the result is final.
    off = dict(left, seq=2, at=2, buttons=0)
    assert server.exchange(off, 8)["beacons"] == [2, -1]
    assert server.exchange(left, 9)["beacons"] == [2, -1]
    assert server.exchange(dict(left, seq=3, at=9), 13)["beacons"] == [1, -1]
    # Tick 9 was simultaneous even though no client saw it at presentation time.
    assert server.exchange(off, 16)["beacons"] == [1, 9]
    assert server.exchange(dict(left, seq=4, at=0), 25)["rollback"][1] == 25 - WINDOW
    assert server.exchange(dict(right, seq=2, at=500), 25)["rollback"][1] == 25
    assert server.exchange(dict(right, seq=3, at=21), 27)["rollback"][1] == 25
    server.exchange(dict(left, op="leave"), 28)
    c = server.exchange(join, 29)
    assert c["you"] != a["you"]
    reply = server.exchange(dict(left, lease=c["lease"], at=25), 30)
    assert reply["rollback"][1] == 29 and reply["beacons"][1] == 9
    reply = server.exchange(dict(right, seq=4, at=40, x=1000), 40)
    start = reply["players"][0][2]
    reply = server.exchange(right, 140)
    assert reply["players"][0][2] == start + HOLD * 140
    server.advance(40 + EXPIRE)
    assert not server.groups and not server.beacons
