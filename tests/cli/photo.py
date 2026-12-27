"""Photographic camera and wavelet regression using real, linear film buffers."""
from statistics import mean

from common import AOVS, capture, check, png, run
from dome import fixture


def noise(root):
    width, height = 85, 49
    opts = ("--quality", "photo", "--aperture", .04, "--focus", 5)
    raw = capture(root / "raw", width, height, "--denoiser", "off", *opts)
    smooth = capture(root / "smooth", width, height, *opts)
    ref = capture(root / "high", width, height, "--no-denoise", *opts, "--spp", 96)
    assert all(raw[key] == smooth[key] == ref[key] for key in AOVS)
    # Same scene and seed, many more camera samples for the reference.
    def error(image):
        return mean(abs(x-y) for x, y in zip(image["color"], ref["color"]))
    print("Mean absolute error before/after", error(raw), error(smooth))
    assert error(smooth) < .86 * error(raw)
    assert abs(mean(smooth["color"]) - mean(ref["color"])) < .022
    repeated = capture(root / "repeated", width, height, "--denoiser", "atrous",
                       "--bounces", 4, *opts, "--tone", "linear", "--exposure", 2)
    assert smooth == repeated  # display transform has no effect on linear HDR
    assert capture(root / "plain", width, height, *opts, "--no-denoise") == raw


def focus(root):
    # A focused chart must stay sharp while adjacent out-of-focus stripes
    # average across material boundaries. Their AOVs remain pinhole samples.
    scene = root / "Aperture.tnm"
    level = ["level Aperture {", "entity Lens { type=camera; pos=0,0,0; target=0,0,-3; fov=48; }",
             "entity Sky { type=sky; horizon=0,0,0; zenith=0,0,0; ground=0,0,0; }"]
    for side, z in enumerate((3, 9)):
        for i in range(16):
            x = ((side * 2 - 1) * 0.39 + (i - 7.5) * 0.036) * z
            e = i % 2
            level.append(f"entity Bar{side}_{i} {{ type=box; pos={x},0,-{z}; "
                         f"size={0.036*z},{0.68*z},{0.001*z}; emission={e},{e},{e}; color=0,0,0; }}")
    scene.write_text("\n".join(level) + "\n}\n")
    options = (132, 72, "--scene", scene, "--quality", "photo", "--bounces", 0, "--aperture", .48,
               "--focus", 3)
    raw = capture(root / "raw", *options, "--no-denoise", "--spp", 8)
    smooth = capture(root / "smooth", *options, "--spp", 8)
    ref = capture(root / "high", *options, "--no-denoise", "--spp", 160)
    assert all(raw[key] == smooth[key] == ref[key] for key in AOVS)

    def error(image, start):
        indices = (3 * (y*132+x) for y in range(22, 50) for x in range(start, start+30))
        return mean(abs(image["color"][i] - ref["color"][i]) for i in indices)
    for x in (20, 82):
        print(x, error(raw, x), error(smooth, x))
    assert error(smooth, 82) < .56 * error(raw, 82)
    assert error(smooth, 20) < error(raw, 20) + .01


def display(root):
    assert "960x540 | 16 samples/pixel" in run("--plan", "--quality", "photo")
    assert "6 samples/pixel" in run("--spp", 6, "--quality", "photo", "--plan")
    for key, bad in [("--denoiser", "invalid"), ("--tone", "invalid")]:
        run("--plan", key, bad, "--quality", "photo", expect=2)
    file = root / "test.png"

    def show(*extra):
        run(*extra, "--quality", "photo", "--width", 59, "--height", 37, "-o", file)
        png(file, 59, 37)
        return file.read_bytes()
    a = show()
    assert a == show("--tone", "filmic", "--spp", 16, "--bounces", 4, "--denoiser", "atrous")
    assert a != show("--tone", "aces")
    assert a != show("--denoiser", "spatial")
    run("--width", 1, "--height", 1, "--quality", "photo", "-o", file)
    png(file, 1, 1)


def parity(root, api):
    fixture(root / "sky.hdr", lambda x, y: (128, 13*x % 256, 8*y, 129))
    opts = (71, 47, "--quality", "photo", "--environment", root / "sky.hdr", "--ssaa", 2,
            "--env-yaw", 77, "--focus", 5.1, "--aperture", .11, "--bounces", 3)
    cpu = capture(root / "ref", *opts)
    gpu = capture(root / "gpu", *opts, backend=api)
    error = mean(abs(x-y) for x, y in zip(cpu["color"], gpu["color"]))
    print(api, "mean absolute error", error)
    assert error < .004


check(dict(photo=noise, photo_focus=focus, filmic=display, photo_vk=lambda p: parity(p, "vulkan"),
           photo_compute=lambda p: parity(p, "compute")))
