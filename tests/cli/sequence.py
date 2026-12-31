from common import AOVS, check, pfm, png, run


def sequence(root):
    series = root / "subdir" / "series"
    out = root / "review" / "final.pfm"
    base = ("--width", 103, "--height", 65, "--spp", 2, "--spin", "$Display", 12)
    run(*base, "--frames", 4, "--sequence", series, "--history", 0.5, "--aov-dir",
        root / "passes", "-o", out)
    files = sorted(series.glob("*.pfm"))
    assert [f.name for f in files] == [f"frame_{i:06d}.pfm" for i in range(4)]
    assert files[-1].read_bytes() == out.read_bytes()
    assert len({f.read_bytes() for f in files}) == 4
    motion = pfm(root / "passes/motion.pfm", 103, 65, 3)
    assert max(map(abs, motion)) > 1
    run(*base, "-o", root / "single.pfm")
    assert files[0].read_bytes() == (root / "single.pfm").read_bytes()
    for opt in [("--spin", "Game", 1), ("--spin", "missing", 1), ("--spin", "Box")]:
        run(*opt, expect=2)
    run("--frames", 4, "--sequence", series, "-o", files[0], expect=1)
    run("--aov-dir", root, "-o", root / "normal.pfm", expect=1)
    run("-o", out / "nested.png", expect=1)


def window(root):
    args = ("--scene", "gallery", "--width", 113, "--height", 65, "--frames", 2,
            "--spp", 1, "--spin", "Joinery", 15, "--orbit", 3, "--history", 0.55)
    run(*args, "-o", root / "a.png", "--aov-dir", root / "a")
    run(*args, "-o", root / "b.png", "--aov-dir", root / "b", window=True)
    png(root / "a.png", 113, 65)
    assert (root / "a.png").read_bytes() == (root / "b.png").read_bytes()
    for name in AOVS:
        file = name + ".pfm"
        assert (root / "a" / file).read_bytes() == (root / "b" / file).read_bytes()
    run("--window", expect=2)


def frame_parity(root):
    args = ("--scene", "gallery", "--width", 137, "--height", 81, "--frames", 3,
            "--spin", "Joinery", 8, "--spp", 2, "--history", 0.65)
    for mode in ("cpu", "vulkan"):
        run(*args, "--sequence", root / mode, "-o", root / (mode+".pfm"),
            backend=mode, allow_skip=mode == "vulkan")
    for i in range(3):
        file = f"frame_{i:06d}.pfm"
        a = pfm(root / "cpu" / file, 137, 81, 3)
        b = pfm(root / "vulkan" / file, 137, 81, 3)
        error = sum(abs(x-y) for x, y in zip(a, b))/len(a)
        print(i, "mean error", error)
        assert error < 0.005


def resume(root):
    args = ("--scene", "gallery", "--width", 92, "--height", 58, "--frames", 7,
            "--sampling", "progressive", "--spin", "Joinery", 7, "--spp", 1)
    run(*args, "--sequence", root / "all", "-o", root / "final.png")
    run(*args, "--from-frame", 4, "--sequence", root / "partial", "-o", root / "last.png")
    subset = sorted((root / "partial").glob("*.png"))
    assert len(subset) == 3
    assert all(p.read_bytes() == (root / "all" / p.name).read_bytes() for p in subset)
    for start, stride, expected in ((0, 4, [0, 4, 6]), (2, 3, [2, 5, 6]), (6, 1000000, [6])):
        folder = root / f"sparse-{start}"
        run(*args, "--sequence", folder, "--from-frame", start, "--sequence-stride", stride,
            "-o", root / "sparse.png")
        files = sorted(folder.glob("*.png"))
        assert [p.name for p in files] == [f"frame_{index:06}.png" for index in expected]
        assert all(p.read_bytes() == (root / "all" / p.name).read_bytes() for p in files)
        assert files[-1].read_bytes() == (root / "final.png").read_bytes()
    for invalid in (0, -1, 1.5, 1000001):
        run(*args, "--sequence", root, "--sequence-stride", invalid, expect=2)
    run(*args, "--sequence-stride", 1, expect=2)
    for invalid in ("on", "auto", 1, "yes"):
        run(*args, "--sequence", root, "--sequence-generated", invalid, expect=2)
    run(*args, "--sequence", root / "off", "--sequence-generated", "off", "-o", root / "off.png")
    assert len(list((root / "off").glob("*.png"))) == 7
    run(*args, "--from-frame", 4, expect=2)
    run(*args, "--from-frame", 7, "--sequence", root, expect=2)


check({"resume": resume, "sequence": sequence, "window": window, "frame_parity": frame_parity})
