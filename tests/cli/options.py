import os
import subprocess
from common import EXE, check, run


def invalid(root):
    out = root / "out.png"
    out.write_bytes(b"original")
    for opts in [
        ("--width", 0), ("--height", -1), ("--width", 8192, "--height", 4096),
        ("--width", "1e2"), ("--frames", 0), ("--spp", 513, "--ssaa", 4),
        ("--tone", "wrong"), ("--history", "nan"), ("--seed", 2147483648),
        ("--fov", 180), ("--aperture", -1), ("--ortho", 2, "--fov", 90),
        ("--backend", "raster"), ("--device", -1), ("--require-gpu",),
        ("--scene", "not_an_asset"), ("--output", "no.bmp"), ("--aov-format", "foo"),
        ("--bounces", 13), ("--width",), ("--unknown",)
    ]:
        text = run("-o", out, *opts, expect=2)
        assert "Tenon" in text, text
        assert out.read_bytes() == b"original"
    link = root / "link.png"
    link.symlink_to(out)
    run("-o", link, "--width", 4, "--height", 4, expect=1)
    assert link.is_symlink() and out.read_bytes() == b"original"


def unsupported(root):
    out = root / "unsupported.png"
    empty = {"VK_DRIVER_FILES": "/missing-tenon-icd"}
    for args, status in ((["--backend", "amd"], 77), (["--backend", "nvidia"], 77),
                         (["--require-gpu"], 77), (["--window"], 2),
                         (["--backend", "cpu", "--vendor", "amd"], 2), ([], 0)):
        p = subprocess.run([EXE, "verify", *args], cwd=root, capture_output=True, text=True,
                           env=dict(os.environ, **empty), timeout=45)
        assert p.returncode == status, (args, p.stdout, p.stderr)
        assert ("Tenon verify PASS" in p.stdout) == (status == 0)
    assert not list(root.iterdir())
    run("-o", out, backend="vulkan", env=empty, expect=77)
    run("-o", out, backend="compute", env=empty, expect=77)
    run("--backend", "amd", "--vendor", "nvidia", "-o", out, expect=2)
    log = run("--list-devices", "-o", out, backend="vulkan", env=empty)
    assert "No Vulkan devices" in log
    assert not out.exists()
    assert "headless" in run("--help")
    assert "DLSS provider unavailable" in run("--upscaler","dlss",expect=77)
    for vendor in ["nvidia","amd"]:
        run("--backend", vendor, "--plan", backend="vulkan", env=empty)
        run("--vendor", vendor, backend="vulkan", env=empty, expect=77)
    run("--vendor", "nvidia", expect=2)
    run("--backend", "auto", "--width", 32, "--height", 18,
        "-o", out, backend="vulkan", env=empty)
    assert out.is_file()


def devices(root):
    log = run("--list-devices", backend="vulkan", directory=root)
    assert not (root / "tenon.png").exists()
    if "No Vulkan devices" in log:
        return
    assert "[0]" in log and "KHR RT" in log
    if "[1]" not in log and "| software |" in log:
        for mode in ("vulkan", "compute", "nvidia", "amd", "auto"):
            run("--require-gpu", "--device", 0, backend=mode, directory=root, expect=77)
        assert not (root / "tenon.png").exists()


check({"invalid": invalid, "unsupported": unsupported, "devices": devices})
