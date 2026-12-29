"""Independently verify bench_crowd.bid at 60 Hz, with output interval one."""
import json
import math
import sys


def verify(stream, count, case, ticks):
    assert 0 < count <= 2048 and 0 <= case <= 2 and ticks > 0
    size = max(8, math.isqrt(count))
    half = (size - 1) * .5
    step = (4, 1.25, .7)[case]
    previous = [((i % size - half) * step, (i // size - half) * step) for i in range(count)]
    checks = 0
    gap = math.inf
    windows = []
    for frame in range(1, ticks + 1):
        # Deliberately use a separate, one-unit broad phase at the end of the
        # step. Each actor travels less than .029 and radius is at most .25.
        bins = {}
        if frame % 60 == 0:
            label, at, elapsed, candidates = next(stream).split()
            assert label == "window" and int(at) == frame
            windows.append(dict(tick=frame, ms=float(elapsed), candidates=float(candidates)))
        for i in range(count):
            x, z, u, v = map(float, next(stream).split())
            ox, oz = previous[i]
            limit = 1.4 + .3 * ((i * 13) % 8) / 8
            assert math.hypot(u, v) <= limit + 1e-9
            assert math.hypot(ox+u/60-x, oz+v/60-z) < 1e-9
            previous[i] = (x, z)
            r = .25 if i % 4 == 3 else .19
            ix, iz = math.floor(x), math.floor(z)
            for k in range(ix-1, ix+2):
                for l in range(iz-1, iz+2):
                    for j, a, b, c, d, s in bins.get((k, l), ()):
                        checks += 1
                        dx, dz, du, dv = x-a, z-b, u-c, v-d
                        speed = du*du + dv*dv
                        t = min(1/60, max(0, (dx*du+dz*dv)/speed)) if speed else 0
                        margin = math.hypot(dx-du*t, dz-dv*t)-r-s
                        assert margin > -1e-9, (frame, i, j, margin)
                        gap = min(gap, margin)
            bins.setdefault((ix, iz), []).append((i, x, z, u, v, r))
    label, average, _, _ = next(stream).split()
    assert label == "ms" and not list(stream)
    return {"agents": count, "case": case, "ticks": ticks, "ms": float(average), "windows": windows,
            "sweptPairs": checks, "minimumClearance": gap if checks else None}


if __name__ == "__main__":
    print(json.dumps(verify(sys.stdin, *map(int, sys.argv[1:])), indent=2))
