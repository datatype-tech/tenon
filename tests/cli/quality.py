from common import check, pfm, png, run


def presets(root):
    for key, size in (
        ("1k", "1024x576"), ("2K", "2560x1440"), ("3k", "3072x1728"),
        ("4k", "3840x2160"), ("5K", "5120x2880"), ("6k", "6144x3456"),
        ("8K", "7680x4320"), ("DCI4K", "4096x2160"), ("1080p", "1920x1080")
    ):
        log = run("--resolution", key, "--plan", "--frames", 3, "--history", 0.5,
                  "--scene", "nonexistent", "--sequence", root / "frames",
                  directory=root, backend="vulkan", env={"VK_DRIVER_FILES": "/missing-icd"})
        assert size in log and "MiB" in log and "No frames rendered" in log, log
    assert not list(root.iterdir())
    for opts in (("--resolution", "7K"), ("--resolution", "8k", "--width", 2),
                 ("--height", 12, "--resolution", "2k"), ("--sampling", "no")):
        run(*opts, "--plan", expect=2)


def temporal(root):
    for mode in ("stable", "progressive"):
        seq = root / mode
        run("--sampling", mode, "--frames", 3, "--sequence", seq, "--spp", 2,
            "--width", 59, "--height", 31, "-o", root / "last.pfm")
        unique = len(set(f.read_bytes() for f in seq.glob("*.pfm")))
        assert unique == (1 if mode == "stable" else 3)


def panel(root, backend="cpu"):
    scene = root / "Panel.tnm"
    base = """
    level Panel {
        entity Lens { type=camera; pos=0,0,2; target=0,0,0; ortho=4; }
        entity Target { type=box; pos=0,0,-0.05; size=4,4,0.1; roughness=0.75; }
        entity Area { type=rect; pos=-1.5,0,2; direction=0.6,0,-0.8;
                      intensity=10; width=0.15; height=0.15; }
    """
    glass = """
        entity Pane { type=box; pos=-0.75,0,1; size=0.8,1.0,0.1;
                      color=0.12,0.5,1; transmission=1; ior=1.5; roughness=0.0; }
    """

    def render(source):
        scene.write_text(source + "}")
        run("--scene", scene, "--width", 33, "--height", 33, "-o", root/"result.pfm",
            "--no-denoise", "--bounces", 0, "--spp", 5, backend=backend, allow_skip=True)
        return pfm(root / "result.pfm", 33, 33, 3)[1632:1635]

    clear, tinted = render(base), render(base + glass)
    assert max(render(base.replace("0.6,0,-0.8", "-0.6,0,0.8"))) == 0
    assert 0 < tinted[0] < tinted[1] < tinted[2] < clear[2]
    assert abs(tinted[0]/tinted[2] - 0.12) < 0.002
    assert abs(tinted[1]/tinted[2] - 0.5) < 0.002


def scale(root, backend="cpu"):
    args = ("--width", 103, "--height", 63, "--upscaler", "spatial", "--render-scale", 0.5,
            "--frames", 2, "--spp", 1, "--history", 0.34)
    run(*args, "-o", "color.png", "--aov-dir", "small", "--aov-format", "png", directory=root,
        backend=backend, allow_skip=True)
    png(root / "color.png", 103, 63)
    png(root / "small" / "albedo.png", 52, 32)
    run(*args, "-o", "raw.pfm", "--aov-dir", "small", directory=root,
        backend=backend, allow_skip=True)
    assert max(pfm(root / "raw.pfm", 103, 63, 3)) > 0.1
    assert max(pfm(root / "small" / "depth.pfm", 52, 32, 1)) > 2.0
    run(*args, "-o", "window.png", directory=root, backend=backend, window=True)
    assert (root / "color.png").read_bytes() == (root / "window.png").read_bytes()
    run("--render-scale", 0.5, expect=2)
    run("--render-scale", 1.3, "--upscaler", "spatial", expect=2)


check({"scale": scale, "scale_vk": lambda p: scale(p, "vulkan"), "presets": presets, "temporal": temporal, "panel": panel,
       "panel_vk": lambda root: panel(root, "vulkan")})
