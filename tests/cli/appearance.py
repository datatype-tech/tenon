"""Shared TML materials must cost one slot and retain authored camera settings."""
from common import AOVS, capture, check, run


def appearance(root):
    path = root / "Hall.tnm"
    props = "color=0.7,0.24,0.02; roughness=0.24; metallic=0.32;"
    lens = 'entity Lens { type=camera; pos=0,1,4; target=0,0,0; %s }'
    light = 'entity Key { type=sun; direction=-1,-1,-1; intensity=2; }'
    material = "entity Brass { type=material; " + props + " }"
    a = "entity A { type=box; pos=-0.55,0,0; %s }"
    b = "entity B { type=sphere; pos=0.55,0,0; %s }"

    def write(body, grade=""):
        path.write_text("level Hall {" + lens % grade + light + body + "}")

    args = (57, 41, "--scene", path, "--spp", 1, "--bounces", 0, "--no-denoise")
    shared = material + a % "material=Brass;" + b % "material=Brass;"
    write(shared)
    gold = capture(root / "gold", *args)
    write(material + a % props + b % props)
    assert capture(root / "own", *args) == gold
    write(shared, "exposure=1; saturation=0;")
    dark = capture(root / "grade", *args, "--saturation", 1)
    assert all(dark[key] == gold[key] for key in AOVS)
    assert max(abs(x - 2*y) for x, y in zip(dark["color"], gold["color"])) < 1e-6
    gray = capture(root / "gray", *args)["color"]
    assert max(abs(x-y) for x, y in zip(gray[::3], gray[2::3])) < 1e-6
    tiles = "".join(f"entity Column{i} {{type=box; pos={i},0,0; material=Brass;}}" for i in range(300))
    write(material + tiles)
    run(*args[2:], "--width", 16, "--height", 12, "-o", root / "many.png")
    for bad, grade, reason in [
        (a % "material=Brass;" + material, "", "unknown material"),
        (material + a % "material=Brass; color=1,1,1;", "", "override"),
        (shared, "vignette=2;", "camera vignette"),
        (shared, "contrast=wrong;", "expected a number"),
        (material, "", "no renderable geometry"),
    ]:
        write(bad, grade)
        message = run(*args[2:], "-o", root / "fail.png", expect=2)
        assert reason in message, message


check({"appearance": appearance})
