"""Deterministic movement, disconnect and objective checks for the signal yard."""
from network.rooms import EXPIRE, HOLD, Rooms


def objectives(rejected):
    server = Rooms()
    join = dict(op="join", room="signal", mode="beacons", v=1)
    with rejected(400):
        server.exchange(dict(join, mode="versus"), 0)
    a = server.exchange(join, 0)
    b = server.exchange(join, 0)
    assert a["beacons"] == b["beacons"] == [0, -1]
    with rejected(409):
        server.exchange(dict(join, mode="free"), 0)
    left = dict(join, lease=a["lease"], op="input", seq=1, x=0, z=1000, buttons=1)
    right = dict(left, lease=b["lease"], z=0)
    # Configure the fixture just outside one disc and exactly on the
    # other one's radius. Movement and scoring below follow live calls.
    pair = server.groups["signal"]
    pair[a["lease"]].x, pair[a["lease"]].z = -4000, -400
    pair[b["lease"]].x, pair[b["lease"]].z = 2200, 1500
    assert server.exchange(dict(left, beacons=[3, 0]), 0)["beacons"] == [0, -1]
    assert server.exchange(right, 0)["beacons"] == [2, -1]
    # No poll falls within the overlap. Both inputs have expired by now.
    at = HOLD * 2
    assert server.exchange(right, at)["beacons"] == [0, 1]
    assert server.exchange(dict(left, seq=2, z=0), at)["beacons"] == [1, 1]
    assert server.exchange(dict(right, seq=2), at)["beacons"] == [3, 1]
    server.exchange(dict(right, op="leave"), at)
    assert server.exchange(dict(left, seq=3), at)["beacons"] == [1, 1]
    assert server.exchange(join, at)["beacons"] == [1, 1]
    server.advance(at + EXPIRE)
    assert not server.beacons
    fresh = server.exchange(join, at + EXPIRE)
    assert fresh["beacons"] == [0, -1]
    server.exchange(dict(join, op="leave", lease=fresh["lease"]), at + EXPIRE)
    assert not server.groups and not server.beacons
