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
    profile = root / "画质 profile.json"
    profile.write_text('{"version":1,"width":320,"filter":"sepia","strength":100,"dlss":"disabled"}')
    filtered = shoot("project", "--graphics", profile)
    assert filtered == shoot("explicit", "--filter", "sepia", "--filter-strength", 100)
    for args in (("--graphics", profile, "--filter", "off"), ("--filter", "off", "--graphics", profile)):
        assert shoot("override", *args) == base
    assert "320x180" in run("--plan", "--graphics", profile)
    assert "disabled" in run("--graphics", profile, "--dlss", "on", expect=2)
    run("--graphics", profile, "--graphics", profile, expect=2)
    run("--graphics", root / "missing.json", expect=2)
    profile.write_text('{"version":1,"unknown":false}')
    run("--graphics", profile, "--plan", expect=2)
    profile.write_text('{"version":1,"dlss":"prefer","dlss_target":72,"aa":"taa"}')
    assert shoot("preferred", "--graphics", profile, "--frames", 3) == shoot("taa", "--frames", 3, "--aa", "taa")
    for mode in ("on", "quality", "balanced", "performance", "ultra-performance", "dlaa"):
        assert "DLSS provider unavailable" in run("--plan", "--dlss", mode, expect=77)
    assert "DLSS provider unavailable" in run("--dlss-info", "--dlss-rr", "on", expect=77)
    for flag in ("auto", "2x", "3x", "4x", "5x", "6x"):
        assert "provider unavailable" in run("--dlss-info", "--frame-generation", flag, expect=77)
    for hz in (0, 30, 165, 1000):
        assert "provider unavailable" in run("--dlss-info", "--dlss-target", hz, expect=77)
        msg = run("--dlss-info", "--frame-target", hz, "--frame-generation", "auto", expect=77)
        assert "provider unavailable" in msg
    for model in ("default", "J", "K", "L", "M"):
        assert "provider unavailable" in run("--dlss-info", "--dlss-model", model, expect=77)
    for model in ("default", "D", "E", "F"):
        assert "provider unavailable" in run("--dlss-info", "--dlss-rr", "on", "--rr-model", model, expect=77)
    for args in (("--dlss-model", "X"), ("--dlss-info", "--rr-model", "E"), ("--dlss-model", "K"),
                 ("--dlss-target", 60), ("--dlss", "dlaa", "--dlss-target", 60),
                 ("--dlss", "on", "--render-scale", .5, "--dlss-target", 60),
                 ("--dlss-info", "--dlss-target", 29), ("--dlss-info", "--dlss-target", 1001),
                 ("--dlss-info", "--dlss-target", 60.5),
                 ("--dlss-info", "--dlss-model", "K", "--dlss-rr", "on"),
                 ("--dlss-info", "--dlss-rr", "on", "--rr-model", "K"),
                 ("--dlss-rr", "on"), ("--dlss-info", "--frame-generation", "auto", "--frame-target", 29),
                 ("--dlss-info", "--frame-target", 1001), ("--dlss-info", "--frame-generation", "2x", "--frame-target", 60), ("--dlss", "on", "--frame-generation", "2x"),
                 ("--dlss", "quality", "--render-scale", .5), ("--frame-generation", "7x"),
                 ("--render-scale", .5, "--dlss", "dlaa"), ("--dlss-rr", "true")):
        run("--plan", *args, expect=2)
    assert "samples/pixel" in run("--plan","--dlss","on","--dlss","off")
    for flags in (("--present", "vulkan"), ("--reflex", "on"), ("--reflex", "boost")):
        assert "require --window and a Vulkan backend" in run(*flags, window=True, expect=2)
    for opts in (("--present", "unknown"), ("--reflex", "yes"), ("--reflex", "boost"),
                 ("--present", "vulkan"), ("--window", "--present", "surface", "--reflex", "on")):
        run("--plan", *opts, expect=2)


check({"picture":picture})
