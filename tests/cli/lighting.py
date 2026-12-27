import math

from common import check, pfm, run

CAMERA = """
    entity Lens { type=camera; pos=0,0,2; target=0,0,0; ortho=4; }
    entity Sky { type=sky; zenith=0,0,0; horizon=0,0,0; ground=0,0,0; }
"""

SURFACE = """
    entity Surface {
        type=box; pos=0,0,-0.05; size=4,4,0.1;
        color=0.25,0.5,0.75; roughness=0.5;
    }
"""

SIDE = "entity Key { type=sun; direction=0.6,0,-0.8; intensity=3; angle=0; }"


def render(root, source, *opts):
    path = root / "Optics.tnm"
    path.write_text("level Optics { " + CAMERA + source + " }")
    run("--scene", path, "--width", 33, "--height", 33, "--no-denoise",
        "--spp", 1, "--bounces", 0, "--aov-dir", root / "aov",
        "--output", root / "result.pfm", *opts)
    return pfm(root / "result.pfm", 33, 33, 3)


def center(image, x=16):
    start = 3*(16*33+x)
    return image[start:start+3].tolist()


def brdf(root):
    sun = f"entity Key {{ type=sun; direction=0,0,-1; angle=0; intensity={math.pi}; }}"
    light = center(render(root, SURFACE + sun))
    # At normal incidence GGX gives 0.16/pi specular plus 0.96*albedo/pi diffuse.
    assert all(abs(a-b) < 1e-5 for a, b in zip(light, (0.4, 0.64, 0.88))), light
    p = "entity Lamp { type=point; pos=0,0,1; range=3; }"
    near = center(render(root, SURFACE + p))[0]
    far = center(render(root, SURFACE + p.replace("0,0,1", "0,0,2")))[0]
    assert abs(near/far-4) < 0.002
    outside = render(root, SURFACE + p.replace("range=3", "range=0.2"))
    assert not any(outside)
    spot = "entity Key {type=spot;pos=0,0,1;direction=0,0,-1;inner=10;outer=25;}"
    cone = render(root, SURFACE + spot)
    assert min(center(cone)) > 0 and not any(center(cone, 22))


def shadows(root):
    blocker = "entity Block {type=box;pos=-0.75,0,1;size=0.21,0.8,0.1;}"
    bright = center(render(root, SURFACE + SIDE))
    assert min(bright) > 0
    dark = center(render(root, SURFACE + SIDE + blocker))
    assert max(dark) == 0
    soft = center(render(root, SURFACE + SIDE.replace("angle=0", "angle=12") + blocker,
                         "--spp", 256))
    assert 0 < max(soft) < max(bright), soft


def mounts(root):
    for lamp in (
        "type=point;pos=0,0,1;",
        "type=sun;direction=0,0,-1;angle=0;",
        "type=spot;pos=0,0,1;direction=0,0,-1;",
    ):
        body = SURFACE + "entity Arm {entity Bulb {" + lamp + "}}"
        assert min(center(render(root, body))) > 0
        assert not any(center(render(root, body, "--frames", 2, "--spin", "Arm", 180)))
    # A lens mounted on a rotating parent sees the opposite face on frame 1.
    path = root / "Orbit.tnm"
    path.write_text("""
level Orbit {
    entity Boom { entity Cam { type=camera; pos=0,0,2; ortho=2; } }
    entity Front { type=box; pos=0,0,0.5; emission=1,0,0; }
    entity Back { type=box; pos=0,0,-0.5; emission=0,0,1; }
}""")
    seq = root / "orbit"
    run("--scene", path, "--spin", "Boom", 180, "--frames", 2, "--width", 33,
        "--height", 33, "--spp", 1, "--bounces", 0, "--no-denoise",
        "--sequence", seq, "-o", root / "last.pfm")
    assert center(pfm(seq / "frame_000000.pfm", 33, 33, 3)) == [1, 0, 0]
    assert center(pfm(seq / "frame_000001.pfm", 33, 33, 3)) == [0, 0, 1]


def reflection(root):
    plate = """
        entity Mirror {
            type=box; pos=0,0,-0.05; size=4,4,0.1;
            color=1,1,1; metallic=1; roughness=0;
        }
        entity Behind {type=box;pos=0,0,3.05;size=4,4,0.1;emission=1,0.5,0;}
    """
    assert not any(center(render(root, plate)))
    color = center(render(root, plate, "--bounces", 1, "--spp", 256))
    assert abs(color[0]-1) < 0.06 and color[0] == 2*color[1] and color[2] == 0, color
    dist = pfm(root / "aov/specular_distance.pfm", 33, 33, 1)
    assert abs(dist[16*33+16]-3.0) < 0.001


def refraction(root):
    plate = """
        entity Pane {
            type=box; pos=0,0,0; size=4,4,0.2;
            color=0.2,0.5,1; transmission=1; ior=1.5; roughness=0;
        }
        entity Back {type=box;pos=0,0,-2;size=4,4,0.1;emission=1,1,1;}
    """
    assert not any(center(render(root, plate, "--bounces", 1)))
    color = center(render(root, plate, "--bounces", 2, "--spp", 256))
    assert 0.8 < color[2] < 1.03
    assert abs(color[0]/color[2]-0.2) < 0.001 and abs(color[1]/color[2]-0.5) < 0.001


check({"brdf": brdf, "shadows": shadows, "reflection": reflection, "refraction": refraction,
       "mounts": mounts})
