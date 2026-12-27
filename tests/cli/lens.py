"""Live lens blur is based on forward depth and works after GPU readback."""
from common import check, pfm, run
import statistics


def lens(root, backend="cpu"):
    scene = root / "Chart.tnm"
    rows = ["level Chart {", "entity Camera { type=camera; pos=0,0,0; target=0,0,-3; fov=48; }",
            "entity Sky { type=sky; horizon=0,0,0; zenith=0,0,0; ground=0,0,0; }"]
    for side, z in enumerate((3, 9)):
        for i in range(32):
            x = ((side * 2 - 1) * 0.38 + (i - 15.5) * 0.018) * z
            e = 4 * (i % 2)
            rows.append(f"entity Stripe{side}_{i} {{ type=box; pos={x},0,-{z}; "
                        f"size={0.018*z},{0.47*z},{0.001*z}; emission={e},{e},{e}; color=0,0,0; }}")
    scene.write_text("\n".join(rows) + "\n}\n")

    def read(plane, radius):
        image = root / "chart.pfm"
        log = run("--scene", scene, "--quality", "live", "--width", "240", "--height", "135",
                  "--aperture", radius, "--focus", plane, "--profile", "-o", image,
                  backend=backend, allow_skip=True)
        assert "lens " in log, log
        pixels = pfm(image, 240, 135, 3)
        return [statistics.pstdev(pixels[3*(240*y+x)] for y in range(45, 85) for x in range(a, a+60))
                for a in (31, 149)]

    plain = read(3, 0)
    first, last = read(3, 0.18), read(9, 0.18)
    print(backend, plain, first, last)
    assert min(plain) > 1.8
    assert first[0] == plain[0] and first[1] < plain[1]*0.42
    assert last[1] == plain[1] and last[0] < plain[0]*0.42


check(dict(lens=lens, lens_vk=lambda p: lens(p, "vulkan"),
           lens_compute=lambda p: lens(p, "compute")))
