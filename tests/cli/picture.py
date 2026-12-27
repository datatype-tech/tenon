"""Display filters run once, before HUD and after the linear beauty/AOV split."""
from common import run, check, capture, png


def picture(root):
    opts = ("--width", 114, "--height", 72, "--spp", 1, "--bounces", 0)
    def shoot(name, *flags):
        path = root / (name+".png")
        run(*opts, *flags, "-o", path, directory=root)
        png(path, 114, 72)
        return path.read_bytes()

    base = shoot("base")
    assert shoot("off", "--aa", "off", "--filter", "off") == base
    frames = {base}
    for name in ("convex", "vignette", "mono", "cinema", "warm", "cool", "sepia"):
        assert shoot(name+"-zero", "--filter", name, "--filter-strength", 0) == base
        frames.add(shoot(name, "--filter", name, "--filter-strength", 100))
    assert len(frames) == 8
    for key, value in [("--aa", "fake"), ("--filter", "ghost"), ("--filter-strength", 101),
                       ("--filter-strength", -1), ("--dlss", "wrong")]:
        run("--plan", key, value, expect=2, directory=root)
    assert capture(root/"ref") == capture(root/"art", 96, 54, "--aa", "fxaa", "--filter", "mono")
    assert shoot("fxaa", "--aa", "fxaa") != base
    assert len({base,shoot("s2", "--aa", "ssaa2"),shoot("s4", "--aa", "ssaa4")}) == 3
    assert shoot("taa", "--frames", 3, "--aa", "taa") == shoot(
        "temporal", "--frames", 3, "--upscaler", "temporal")
    assert "DLSS provider unavailable" in run("--plan","--dlss","on",expect=77)
    assert "samples/pixel" in run("--plan","--dlss","on","--dlss","off")


check({"picture":picture})
