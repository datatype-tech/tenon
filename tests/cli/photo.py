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


check(dict(photo=noise, filmic=display, photo_vk=lambda p: parity(p, "vulkan"),
           photo_compute=lambda p: parity(p, "compute")))
