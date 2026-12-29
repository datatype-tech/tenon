"""Known radiance, light size and per-emitter transmittance in live CPU mode."""
from math import pi
from common import check, pfm, run


def lighting(root):
    scene = root / "Meters.tnm"
    target = root / "film.pfm"

    def read(lights, ior=1.5, rough=.5):
        scene.write_text(f"""level Meters {{
            entity Eye {{ type=camera; pos=0,0,4; target=0,0,0; ortho=4; }}
            entity Night {{ type=sky; zenith=0,0,0; horizon=0,0,0; ground=0,0,0; }}
            entity Screen {{ type=box; pos=0,0,-0.1; size=4,4,0.2; color=0,0,0;
                            ior={ior}; roughness={rough}; }}
            {lights}
        }}""")
        # This test measures only direct lighting. With automatic bounces a
        # polished card may select the path tracer on Bid-only builds. The
        # separate mirror test covers that mode and the explicit opt-out.
        log = run("--scene", scene, "--width", 75, "--height", 75, "--quality", "live", "--bounces", 0,
                  "--no-denoise", "--profile", "--threads", 3, "-o", target)
        assert "CPU live" in log, log
        return pfm(target, 75, 75, 3)[3*(37*75+37)]

    # At normal incidence the GGX term is F0 / (4*pi*alpha^2).
    sun = "entity Head { type=sun; direction=0,0,-1; intensity=2; color=1,1,1; angle=0; }"
    for ior in (1, 1.33, 1.5, 2):
        value = read(sun, ior)
        expected = 2*((ior-1)/(ior+1))**2/(4*pi*.5**4)
        assert abs(value - expected) < 1e-5, (ior, value, expected)

    # A wide lamp illuminates a broader footprint and lowers the on-axis peak.
    point = "entity Head { type=point; pos=0,0,2; intensity=8; color=1,1,1; radius=%s; }"
    small, wide = (read(point % radius, rough=.3) for radius in (.01, 1))
    assert 0 < wide < small * .4, (small, wide)

    # A second light must cast a shadow too. Both faces of the translucent
    # blocker attenuate its direct light, leaving the primary ray unobstructed.
    rim = """entity Back { type=sun; direction=0,0,1; intensity=0.2; }
             entity Rim { type=point; pos=-2,0,2; intensity=80; color=1,1,1; }"""
    card = "entity Flag { type=box; pos=-1,0,1; size=0.45,0.9,0.1; %s }"
    bright = read(rim)
    dark = read(rim + card % "")
    half = read(rim + card % "alpha=blend; opacity=0.5;")
    assert bright > .01 and dark == 0 and abs(half/bright - .25) < 1e-5, (bright, dark, half)


check({"preview_light": lighting})
