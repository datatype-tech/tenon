"""Resolve HDR before UI. Verify all subpixels including near-post effects."""
from common import check, run, pfm, png


def check_frame(root, backend):
    def shoot(w, h, n, name, *opts):
        return run("--width", w, "--height", h, "--supersample", n, "--quality", "live",
                   "--scene", "ocean", "--lod", 2, "--time", 0.39, "--hour", 5.02,
                   "--bloom", 0.36, "--vignette", 0.21, "--contrast", 1.02, "--saturation", 1.09,
                   *opts, "-o", name, backend=backend, directory=root, allow_skip=backend != "cpu")

    w, h = 49, 31
    for n in (2, 3, 4):
        xres, yres = w*n, h*n
        shoot(xres, yres, 1, "large.pfm")
        src = pfm(root / "large.pfm", xres, yres, 3)
        log = shoot(w, h, n, "small.pfm")
        dst = pfm(root / "small.pfm", w, h, 3)
        assert f"{n*n} samples/pixel" in log
        errors = []
        for y in range(h):
            for x in range(w):
                for k in range(3):
                    mean = sum(src[3*((y*n+j)*xres+x*n+i)+k]
                               for j in range(n) for i in range(n))/(n*n)
                    errors.append(abs(mean-dst[(y*w+x)*3+k])/max(mean, 1))
        assert max(errors) < 2e-6, max(errors)
    shoot(w, h, 2, "output.png", "--aov-dir", "aovs")
    png(root / "output.png", w, h)
    pfm(root / "aovs/depth.pfm", 2*w, 2*h, 1)
    if backend == "cpu":
        for opts in [("--supersample", 5), ("--supersample", 0), ("--width", 5000),
                     ("--render-scale", 0.5), ("--upscaler", "temporal")]:
            run("--plan", "--supersample", 2, *opts, expect=2, directory=root)


check({"resolve": lambda root: check_frame(root, "cpu"),
       "resolve_vk": lambda root: check_frame(root, "vulkan"),
       "resolve_compute": lambda root: check_frame(root, "compute")})
