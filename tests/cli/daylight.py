"""The solar clock follows shot time, including seeks. Reject invalid overrides."""
from common import check, pfm, run


def daylight(root):
    size = (176, 99)

    def render(hour, *args):
        run("--quality", "live", "--scene", "ocean", "--lod", 2, "--width", size[0],
            "--height", size[1], "--hour", hour, *args, "-o", "shot.pfm", directory=root)
        return pfm(root / "shot.pfm", *size, 3)

    noon = render(12, "--time", 0.5)
    assert noon == render(0, "--day-length", 1, "--fps", 4, "--frames", 3)
    night = render(24, "--time", 1)
    assert night == render(0, "--day-length", 1, "--time", 1)
    assert night == render(0, "--day-length", 1, "--fps", 4, "--frames", 5)
    row = size[0] * 3
    # PFM scanlines start at the bottom of the frame.
    for area in (slice(0, row * 25), slice(row * 80, None)):
        assert sum(noon[area]) > 2.5 * sum(night[area])
    west = render(17.5)
    east = render(17.5, "--north", 68)
    assert sum(abs(a-b) for a, b in zip(west, east)) > 0.06 * len(west)
    assert render(0, "--latitude", 75, "--declination", 23) != night
    for options in [("--hour", 25), ("--hour", -1), ("--hour", 4, "--day-length", 0),
                    ("--north", 361), ("--hour", 12, "--declination", 95), ("--day-length", 24),
                    ("--latitude", 0), ("--hour", 17, "--weather", "off")]:
        run(*options, expect=2, directory=root)


check(dict(daylight=daylight))
