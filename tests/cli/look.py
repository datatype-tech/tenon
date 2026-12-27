"""Evaluate a camera look from keyed or constant values, without touching ID and depth."""
import json

from common import ROOT, check, run, pfm

BASE = ("--width", 160, "--height", 90, "--scene", "ocean", "--quality", "live",
        "--lod", 2, "--no-hud")


def look(root):
    track = root / "time.json"

    def keys(*rows):
        track.write_text(json.dumps(dict(version=1, duration=2, look=rows)))

    def shoot(name, *opts):
        run(*BASE, *opts, "-o", name + ".pfm", directory=root)
        return pfm(root / (name + ".pfm"), 160, 90, 3)

    keys(["hour", [[0, 23, "step"], [2, 25, "linear"]]],
         ["saturation", [[0, 1, "step"], [1, 0, "smooth"]]],
         ["exposure", [[0, -1, "linear"], [2, 1, "cubic"]]],
         ["temperature", [[0, -0.1, "step"]]],
         ["bloom", [[0, 0.2, "step"]]], ["contrast", [[0, 1.1, "step"]]],
         ["fog", [[0, 0.009, "step"]]], ["vignette", [[0, 0.3, "step"]]])
    via = ("--timeline", track)
    mid = shoot("mid", *via, "--time", 1)
    assert mid == shoot("sequence", *via, "--frames", 3, "--fps", 2)
    assert mid == shoot("manual", "--hour", 0, "--time", 1, "--contrast", 1.1, "--saturation", 0,
                        "--fog", 0.009, "--temperature", -0.1, "--vignette", 0.3, "--bloom", 0.2)
    assert max(abs(x-y) for x, y in zip(mid[::3], mid[2::3])) < 1e-6
    assert mid != shoot("override", *via, "--time", 1, "--saturation", 1)
    assert mid != shoot("day", *via, "--time", 1, "--hour", 12)
    raw = shoot("raw", "--time", 0.3, "--aov-dir", "a")
    graded = shoot("graded", "--time", 0.3, "--contrast", 0.82, "--bloom", 0.5, "--aov-dir", "b")
    assert graded != raw
    for path in (root / "a").glob("*.pfm"):
        assert path.read_bytes() == (root / "b" / path.name).read_bytes()
    for bad in [["hour", [[0, 241, "step"]]], ["bloom", []], ["fog", [[0, 0.1, "bad"]]],
                ["contrast", [[0, 1, "step"], [3, 1, "step"]]], ["unknown", [[0, 1, "step"]]]]:
        keys(bad)
        run(*BASE, *via, expect=1, directory=root)
    for flag, x in [("--contrast", 0), ("--saturation", 4), ("--bloom", -1), ("--vignette", 1.5)]:
        run(*BASE, flag, x, expect=2, directory=root)
    sample = ROOT / "samples/timelines/BlueHour.json"
    assert shoot("evening", "--timeline", sample, "--time", 3.9) != shoot(
        "morning", "--timeline", sample, "--time", 13.2)


check(dict(look=look))
