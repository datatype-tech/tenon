"""Water, volumetric liquid, precipitation and deterministic timeline samples."""
from common import check, png, pfm, run


BASE = ("--quality", "live", "--width", 144, "--height", 80, "--lod", 2)


def water(root, backend):
    def render(*args):
        return run(*BASE, *args, backend=backend, directory=root, allow_skip=backend != "cpu")

    results = set()
    for name in ("ocean", "river", "falls", "burst", "ichor"):
        opts = ("--scene", name, "--time", 0.1)
        log = render(*opts, "--frames", 3, "--fps", 10, "--profile", "--sequence", name,
                     "--aov-dir", "passes", "-o", "last.png")
        assert "profile 3 frame(s)" in log and "water " in log and "weather " in log, log
        frames = sorted((root / name).glob("*.png"))
        assert len(frames) == 3 and len({p.read_bytes() for p in frames}) == 3
        png(frames[-1], 144, 80)
        assert frames[-1].read_bytes() == (root / "last.png").read_bytes()
        assert max(map(abs, pfm(root / "passes/motion.pfm", 144, 80, 3))) > 0
        results.add(frames[-1].read_bytes())
        # Recreate the state from the same timestamp without integrating earlier output frames.
        render("--scene", name, "--time", 0.3, "--aov-dir", "seekpasses", "-o", "seek.png")
        assert frames[-1].read_bytes() == (root / "seek.png").read_bytes(), name
        if backend == "cpu":
            render(*opts, "--frames", 3, "--fps", 10, "--from-frame", 1,
                   "--sequence", "part", "--aov-dir", "partpasses", "-o", "part.png")
            for frame in frames[1:]:
                assert frame.read_bytes() == (root / "part" / frame.name).read_bytes(), name
    assert len(results) == 5


def atmosphere(root):
    def picture(*args):
        run(*BASE, "--scene", "ocean", "--time", 1.2, *args, "-o", "sky.png", directory=root)
        return (root / "sky.png").read_bytes()

    skies = [picture("--weather", style)
             for style in ("clear", "sunset", "cloudy", "fog", "rain", "storm", "snow", "off")]
    assert len(set(skies)) == 8
    assert picture("--wind", 0) != picture("--wind", 25)
    for flag, value in (("--weather", "broken"), ("--wind", "nan"), ("--wind", -1), ("--wind", 86)):
        run(*BASE, flag, value, expect=2, directory=root)


check(dict(water=lambda p: water(p, "cpu"), water_vk=lambda p: water(p, "vulkan"),
           water_compute=lambda p: water(p, "compute"), atmosphere=atmosphere))
