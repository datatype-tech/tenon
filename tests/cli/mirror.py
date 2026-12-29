"""The card is behind the eye. A screen-space effect cannot see it."""
from common import check, pfm, run


def mirror(root, backend="cpu"):
    path = root / "Mirror.tnm"
    image = root / "Color.pfm"
    w, h = 96, 64
    pane = """entity Glass { type=box; pos=0,0,1; size=1,3,0.2; color=1,1,1;
                              transmission=1; ior=1; roughness=0; }"""
    mask = "entity Stop { type=box; pos=0,0,1; size=1,3,0.2; color=0,0,0; }"

    def render(rough, extra="", *args):
        path.write_text(f"""level Mirror {{
          entity Camera {{ type=camera; pos=0,0,0; target=0,0,-4; ortho=4; }}
          entity Black {{ type=sky; horizon=0,0,0; zenith=0,0,0; ground=0,0,0; }}
          entity Face {{ type=box; pos=0,0,-4.1; size=8,6,0.2; color=0,0,0;
                         roughness={rough}; ior=1.5; }}
          entity Card {{ type=box; pos=0,0,2; size=2,2,0.1; color=0,0,0; emission=10,2,0; }}
          {extra}
        }}""")
        run("--scene", path, "--quality", "live", "--width", w, "--height", h,
            "--no-denoise", "--threads", 3, *args, "-o", image, backend=backend, allow_skip=True)
        film = pfm(image, w, h, 3)
        i = (h//2*w + w//2)*3
        assert film[i + 24*3] < .0001, film[i + 24*3]
        return film[i:i+3]

    def assert_pixel(rgb, weight):
        for sample, light in zip(rgb, (10, 2, 0)):
            assert abs(sample - .04*weight*light) < 2.e-5, (rgb, weight)

    # Both the single-ray fast path and the tiled reference integrator must
    # preserve the primary depth, even when the reflected card is farther away.
    assert_pixel(render(.05), .976)
    assert_pixel(render(.05, "", "--aov-dir", root / "buffers"), .976)
    assert max(abs(z-4) for z in pfm(root / "buffers/depth.pfm", w, h, 1)) < 1.e-4
    assert_pixel(render(.05, pane), .976)
    assert_pixel(render(.05, mask), 0)
    assert_pixel(render(.05, "", "--bounces", 0), 0)
    assert_pixel(render(.2225), .5*(1-.48*.2225))
    assert_pixel(render(.36), 0)


check({"mirror": mirror, "mirror_vk": lambda root: mirror(root, "vulkan"),
       "mirror_compute": lambda root: mirror(root, "compute")})
