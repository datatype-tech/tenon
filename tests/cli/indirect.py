"""Exercise probe sampling on odd image sizes, thin silhouettes and moving views."""
from common import AOVS, capture, check, pfm, run


def test_probes(root, backend):
    opts = ("--scene", "gallery", "--bounces", 0, "--spp", 1, "--no-denoise")
    direct = capture(root / "direct", 79, 47, *opts, backend=backend)
    indirect = capture(root / "indirect", 79, 47, *opts, "--gi", "probes", backend=backend)
    # Only radiance can change. In particular the ray-hit cache for the gather
    # must never overwrite motion vectors, depth or packed object identities.
    for channel in AOVS:
        assert direct[channel] == indirect[channel], channel
    cascades = capture(root / "radiance", 79, 47, *opts, "--gi", "radiance", backend=backend)
    for channel in AOVS:
        assert direct[channel] == cascades[channel], channel
    assert sum(y > x+0.001 for x,y in zip(direct["color"],cascades["color"])) > 300
    delta = [b-a for a, b in zip(direct["color"], indirect["color"])]
    assert min(delta) >= -1e-6 and sum(x > 0.001 for x in delta) > 300
    still = root / "still.pfm"
    run(*opts, "--gi", "probes", "--width", 79, "--height", 47,
        "--frames", 3, "-o", still, backend=backend)
    assert indirect["color"] == pfm(still, 79, 47, 3)

    motion = root / "moving"
    run(*opts, "--gi", "probes", "--width", 83, "--height", 49, "--frames", 3,
        "--upscaler", "temporal", "--render-scale", "0.625", "--orbit", 3,
        "--sequence", motion, "-o", root / "end.pfm", backend=backend)
    frames = [pfm(motion / f"frame_{k:06d}.pfm", 83, 49, 3) for k in range(3)]
    assert frames[0] != frames[1] != frames[2]
    assert frames[2] == pfm(root / "end.pfm", 83, 49, 3)


def test_settings(root):
    for args in (("--gi", "unknown"), ("--gi", "probes", "--bounces", 1),
                 ("--bounces", 1, "--gi", "probes"), ("--quality", "unknown"),
                 ("--bounces", 2, "--gi", "radiance"), ("--gi-budget", 8),
                 ("--gi", "radiance", "--gi-budget", -1), ("--gi-budget", 1135, "--gi", "radiance")):
        run(*args, "--plan", expect=2, directory=root)
    for k, args in enumerate((("--quality", "live", "--spp", 2),
                              ("--spp", 2, "--quality", "live"))):
        run("--width", 27, "--height", 15, "--gi", "probes", *args, "-o", root / f"{k}.pfm")
    assert pfm(root / "0.pfm", 27, 15, 3) == pfm(root / "1.pfm", 27, 15, 3)
    run("--width", 3, "--height", 1, "--gi", "probes", "--quality", "live", "-o", root / "tiny.pfm")
    pfm(root / "tiny.pfm", 3, 1, 3)
    log = run("--scene", "gallery", "--width", 48, "--height", 27, "--frames", 3,
              "--gi", "radiance", "--quality", "live", "--profile", "-o",root/"cells.pfm")
    assert "GI cells 1134 | reused 1134 | updated 0 | transport rays 0" in log, log
    log = run("--scene", "ocean", "--lod", 2, "--width", 80, "--height", 45, "--frames", 4,
              "--gi-budget", 150, "--gi", "radiance", "--quality", "live", "--profile",
              "-o", root / "bounded.pfm")
    assert "pending " in log and "pending 0 " not in log, log


check({"indirect": lambda r: test_probes(r, "cpu"),
       "indirect_vk": lambda r: test_probes(r, "vulkan"),
       "indirect_compute": lambda r: test_probes(r, "compute"),
       "indirect_settings": test_settings})
