"""Parallel camera projection in the low-latency CPU renderer."""
from common import check, run, pfm


def ortho(root):
    scene = root / "Signals.tnm"
    output = root / "live.pfm"
    # The plates have identical heights at widely different distances. A filter
    # ahead of the right plate tests the origin used for subsequent hits.
    source = """level Signals {
        entity Eye { type=camera; pos=0,0,4; target=0,0,0; ortho=4; }
        entity Night { type=sky; zenith=0,0,0; horizon=0,0,0; ground=0,0,0; }
        entity Near { type=box; pos=-2,0,2; size=1,1,0.1; color=0,0,0; emission=1,0,0; }
        entity Far { type=box; pos=2,0,-9; size=1,1,0.1; color=0,0,0; emission=0,0,1; }
        entity Film { type=box; pos=2,0,1; size=1,1,0.1; color=0,0,0; emission=0,1,0;
                      alpha=blend; opacity=0.5; }
    }"""
    scene.write_text(source)
    args = ["--scene", scene, "--width", 160, "--height", 80, "--no-denoise", "--profile", "-o", output]
    reference = None
    for threads in (1, 3, 0):
        log = run(*args, "--threads", threads, "--quality", "live")
        assert "CPU live" in log and "CPU path tracer" not in log, log
        linear = pfm(output, 160, 80, 3)
        if reference is None:
            reference = linear
        assert reference == linear, threads
        rows = []
        for y in range(80):
            row = [sum(linear[i:i+3]) for i in range(y*480, (y+1)*480, 3)]
            lit = [x for x, v in enumerate(row) if v > .01]
            if lit:
                assert lit == [*range(30, 50), *range(110, 130)], (y, lit)
                rows.append(y)
        assert rows == list(range(30, 50)), rows
        red, mixed = (linear[i:i+3] for i in (40*480+120, 40*480+360))
        assert list(red) == [1, 0, 0], red
        # Two faces of the half-opacity box leave one quarter of the rear emission.
        assert list(mixed) == [0, .75, .25], mixed

    # Explicitly requested sample counts keep the full integrator.
    log = run(*args, "--quality", "live", "--spp", 3)
    assert "CPU path tracer" in log, log


check({"ortho": ortho})
