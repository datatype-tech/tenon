from common import AOVS, capture, check, png, run


def stable(root):
    a = capture(root / "a")
    b = capture(root / "b")
    c = capture(root / "c", 96, 54, "--spp", 7, "--seed", 8)
    assert a == b and a["color"] != c["color"]
    assert all(a[k] == c[k] for k in AOVS)
    assert max(a["depth"]) > 2 and min(a["depth"]) == 0
    assert max(a["specular_distance"]) > 0.5 and all(v == 0 for v in a["motion"])
    assert min(a["normal"]) < -0.5 and max(a["normal"]) > 0.99
    assert set(a["id"]) == {0, 2, 4, 5, 6, 7}
    assert 0 <= min(a["albedo"]) <= max(a["albedo"]) <= 1


def denoise(root):
    raw = capture(root / "raw", 96, 54, "--no-denoise")
    result = capture(root / "out")
    assert all(raw[k] == result[k] for k in AOVS)
    assert raw["color"] != result["color"]

    def variation(image):
        values = image["color"]
        return sum(abs(values[i] - values[i+3]) for i in range(len(values)-3)
                   if image["id"][i//3] == image["id"][i//3+1])
    assert variation(result) < variation(raw) * 0.9


def camera(root):
    a = capture(root / "a", 104, 68, "--frames", 2)
    b = capture(root / "b", 104, 68, "--frames", 2, "--orbit", 4, "--history", 0.8)
    c = capture(root / "c", 104, 68, "--ortho", 5, "--ssaa", 2, "--bounces", 0)
    assert max(map(abs, a["motion"])) < 0.001
    assert max(map(abs, b["motion"])) > 1 and a["id"] != b["id"]
    assert c["id"] != b["id"]
    d = capture(root / "d", 104, 68, "--aperture", 0.25, "--focus", 5)
    e = capture(root / "e", 104, 68)
    assert all(d[k] == e[k] for k in AOVS) and d["color"] != e["color"]


def formats(root):
    opts = ("--width", 89, "--height", 63, "--output", "test image.png")
    run(*opts, "--aov-dir", "layers", "--aov-format", "png", directory=root)
    path = root / "test image.png"
    before = path.read_bytes()
    png(path, 89, 63)
    for name in AOVS:
        png(root / "layers" / (name + ".png"), 89, 63)
    run(*opts, "--tone", "reinhard", "--exposure", -1.5, directory=root)
    png(path, 89, 63)
    assert before != path.read_bytes()


def parity(root, backend="vulkan"):
    options = (137, 79, "--frames", 2, "--orbit", 3, "--history", 0.6, "--ssaa", 2)
    ref = capture(root / "cpu", *options)
    out = capture(root / "gpu", *options, backend=backend)
    for key in ref:
        error = sum(abs(x-y) for x, y in zip(out[key], ref[key])) / len(out[key])
        print(key, "mean absolute error", error)
        assert error < (0.01 if key == "specular_distance" else 0.004)


def tiles(root, backend="vulkan"):
    # Cross both tile boundaries and verify the halo of the denoiser.
    opts = (519, 515, "--spp", 1, "--bounces", 1)
    ref = capture(root / "ref", *opts)
    vk = capture(root / "vk", *opts, backend=backend)
    for rows in (True, False):
        error = []
        for i, (a, b) in enumerate(zip(ref["color"], vk["color"])):
            x = i//3 % 519
            y = 514 - i//3//519
            if 509 <= (y if rows else x) <= 514:
                error.append(abs(a-b))
        assert sum(error)/len(error) < 0.004


check({"stable": stable, "denoise": denoise, "formats": formats, "camera": camera,
       "parity": parity, "tiles": tiles, "compute_parity": lambda p: parity(p, "compute"),
       "compute_tiles": lambda p: tiles(p, "compute")})
