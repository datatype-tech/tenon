"""Numerical RGBE fixtures. Check orientation, linearity and estimator energy."""
from common import check, pfm, run
from statistics import mean

HEADER = b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 16 +X 32\n"


def fixture(path, color):
    # Each scanline has four literal spans, including the shared exponent.
    data = bytearray(HEADER)
    for y in range(16):
        data.extend((2, 2, 0, 32))
        for k in range(4):
            data.append(32)
            data.extend(color(x, y)[k] for x in range(32))
    path.write_bytes(data)


def capture(root, api, sky, yaw=0, ev=0, card=False, bounces=0, spp=1, override=False):
    level = root / "Studio.tnm"
    lamp = "" if override else f'environment="{sky}"; yaw={yaw}; exposure={ev};'
    pos = 0 if card else 8
    level.write_text(f"""level Studio {{
        entity Lens {{ type=camera; pos=0,0,2; target=0,0,0; ortho=1; }}
        entity Sky {{ type=sky; {lamp} }}
        entity Card {{ type=box; pos={pos},0,0; size=3,3,0.1; color=0.5,0.5,0.5;
                       ior=1; roughness=0.8; }}
    }}""")
    extra = ["--environment", root / sky, "--env-yaw", yaw, "--env-exposure", ev] if override else []
    out = root / "dome.pfm"
    run("--scene", level, "--width", 32, "--height", 12, "--no-denoise",
        "--spp", spp, "--bounces", bounces, "-o", out, *extra,
        backend=api, allow_skip=api != "cpu")
    return pfm(out, 32, 12, 3)


def probe(api):
    def test(root):
        path = root / "sky.hdr"
        fixture(path, lambda x, y: (128, 64, 32, 129))
        for card, bounces, spp, expected in [(False, 0, 1, 1), (True, 0, 1, .5), (True, 1, 48, .5)]:
            image = capture(root, api, path.name, card=card, bounces=bounces, spp=spp)
            for k in range(3):
                value = mean(image[k::3])
                # Radiance decodes mantissas at their bin centres.
                reference = expected * ((128 >> k) + .5) / 128
                assert abs(value - reference) < (.025 if bounces else .002), (api, value, k, card, bounces)
        fixture(path, lambda x, y: (8*x, 8*y, 128, 129))
        def pixel(**opts):
            return capture(root, api, path.name, **opts)[:3]
        # -Z is centred. A half-turn filters across the wrap, not the nearest edge.
        center = pixel()
        assert abs(center[0] - 124.5/128) < .002 and abs(center[1] - 60.5/128) < .002, center
        seam = pixel(yaw=180)
        assert abs(seam[0] - center[0]) < .01, (api, seam, center)
        left = pixel(yaw=90)
        right = pixel(yaw=-90, override=True, ev=1)
        assert abs(left[0] - 60.5/128) < .003 and abs(right[0] - 188.5/64) < .003, (left, right)
        assert abs(right[2] - 128.5/64) < .001
        if api == "cpu":
            args = ("--width", 16, "--height", 8, "-o", root / "never.png")
            for bad in (("--env-yaw", 45), ("--env-exposure", 0), ("--environment", path,
                                                                 "--env-exposure", 17)):
                run(*args, *bad, expect=2)
            path.write_bytes(b"not hdr")
            log = run(*args, "--environment", path, expect=1)
            assert "Radiance HDR" in log and not (root / "never.png").exists(), log
    return test


if __name__ == "__main__":
    check({"dome": probe("cpu"), "dome_vk": probe("vulkan"), "dome_compute": probe("compute")})
