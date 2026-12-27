"""A real GLB actor, shared props and a paged terrain in the same CPU/GPU film."""
import re

from common import check, pfm, run

BASE = ("--scene", "ridge", "--width", 127, "--height", 73, "--lod", 2,
        "--spp", 1, "--bounces", 0, "--clip", "Salute", "--time", "0.32")


def ridge(root, backend):
    still = root / "sunset.pfm"
    log = run(*BASE, "--detail-px", "0.75", "--weather", "sunset", "-o", still,
              backend=backend, allow_skip=backend != "cpu")
    match = re.search(r"terrain triangles (\d+)/134217728 .*pages (\d+).*stitched edges (\d+)", log)
    assert match, log
    triangles, pages, seams = map(int, match.groups())
    assert 1 < pages <= 176 and 128*pages < triangles <= 224*pages and seams > 0, log
    assert re.search(r"animated [1-9]\d*", log), log
    sunset = pfm(still, 127, 73, 3)
    storm = root / "storm.pfm"
    log = run(*BASE, "--detail-px", "0.75", "--weather", "storm", "--frames", 3, "--orbit", "0.07",
              "--wind", 12, "-o", storm, backend=backend)
    assert re.search(r"reused [1-9]\d*", log), log
    assert sum(sunset) > 1.2*sum(pfm(storm, 127, 73, 3))
    if backend != "cpu":
        reference = root / "cpu.pfm"
        run(*BASE, "--detail-px", "0.75", "--weather", "sunset", "-o", reference)
        pixels = pfm(reference, 127, 73, 3)
        delta = sum(abs(a-b) for a, b in zip(pixels, sunset))/len(pixels)
        assert delta < 0.02, delta


def detail(root):
    for flag, val in (("--wind", "86"), ("--detail-px", "-1"), ("--detail-px", "65"),
                      ("--weather", "no-such-weather")):
        run("--plan", flag, val, directory=root, expect=2)
    for k, detail in enumerate((0, 1.5)):
        log = run("--scene", "builtin:Gate", "--width", 134, "--height", 80, "--lod", 0,
                  "--spp", 1, "--bounces", 0, "--detail-px", detail, "-o", root / f"{k}.pfm")
        if k:
            match = re.search(r"model triangles (\d+)/(\d+)", log)
            assert match and 0 < int(match[1]) < int(match[2]), log
        assert max(pfm(root / f"{k}.pfm", 134, 80, 3)) > 0.1


check({"ridge": lambda root: ridge(root, "cpu"), "cluster_options": detail,
       "ridge_vk": lambda root: ridge(root, "vulkan"),
       "ridge_compute": lambda root: ridge(root, "compute")})
