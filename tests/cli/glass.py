"""Check the low-sample live path against an analytic parallel slab."""
from math import asin, cos, radians, sin
from common import check, pfm, run


def glass(root, backend="cpu"):
    scene = root / "Lens.tnm"
    result = root / "live.pfm"
    width, height = 160, 90

    def render(body, *args):
        scene.write_text("""
level Lens {
    entity Eye { type=camera; pos=0,0,0; target=0,0,-4; ortho=4.5; }
    entity Black { type=sky; zenith=0,0,0; horizon=0,0,0; ground=0,0,0; }
""" + body + "}")
        run("--scene", scene, "--width", width, "--height", height, "--quality", "live", *args,
            "-o", result, backend=backend, allow_skip=True)
        data = pfm(result, width, height, 3)

        def pixel(x, y):
            i = 3*(x+(height-y-1)*width)
            return data[i:i+3]

        return pixel

    pane = """
    entity Beam { type=box;pos=0,0,-10;size=0.4,4.3,0.1;emission=1,1,1; }
    entity Glass { type=box;pos=0,0.92,-4;rot=0,45,0;size=10,1.5,0.8;
                   color=0.1,0.61,0.96;transmission=1;ior=1.5;roughness=0; }
    entity Clear { type=box;pos=0,-0.92,-4;rot=0,45,0;size=10,1.5,0.8;
                   color=1,1,1;transmission=1;ior=1;roughness=0; }
"""
    pix = render(pane)
    angle = radians(45)
    inside = asin(sin(angle)/1.5)
    expected = .8 * sin(angle-inside) / cos(inside) * height/4.5
    for y, offset in ((26, expected), (63, 0)):
        marks = [x+.5 for x in range(width) if pix(x,y)[2] > .6]
        assert len(marks) == 8, (backend, y, marks)
        assert abs(sum(marks)/len(marks)-width/2-offset) < .55, marks
    r, g, b = pix(85,26)
    assert .86 < b < .91 and abs(g/b-.61/.96) < .001 and abs(r/b-.1/.96) < .001, (r,g,b)
    assert min(pix(80,63)) > .999
    assert max(render(pane, "--bounces", 0)(85,26)) < .001

    inside = render("""
    entity Prism { type=box;size=12,8,3;rot=0,50,0;color=1,1,1;transmission=1;ior=1.5; }
    entity Back { type=box;pos=0,0,-7;size=14,8,0.1;emission=1,0,0; }
    entity Return { type=box;pos=0.96,0,-2.5;size=0.2,1.8,0.9;emission=0,1,0; }
""")
    r, g, b = inside(80,45)
    assert g > .9 and r+b < .001, (r,g,b)


check({"glass": glass, "glass_vk": lambda root: glass(root, "vulkan"),
       "glass_compute": lambda root: glass(root, "compute")})
