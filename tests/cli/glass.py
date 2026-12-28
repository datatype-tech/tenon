"""Check the low-sample live path against an analytic parallel slab."""
from math import asin, cos, radians, sin
from common import check, pfm, run
import json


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

    # Unit IOR and an on-axis ray isolate Beer-Lambert absorption from
    # Fresnel losses. Doubling path length must square transmittance.
    volume = """
    # glTF opens unlit files with a studio sun. Preserve the dark room explicitly.
    entity Unlit { type=sun; direction=0,-1,0; intensity=0; }
    entity Dye { type=material; color=1,1,1; transmission=1; ior=1;
        attenuation_color=0.25,0.5,1; attenuation_distance=0.45; }
    entity Thin { type=box; pos=-1.5,0,-3; size=1,2,0.45; material=Dye; }
    entity Thick { type=box; pos=1.5,0,-3; size=1,2,0.90; material=Dye; }
    entity Screen { type=box; pos=0,0,-6; size=7,4,0.1; emission=1,1,1; }
"""
    def close(actual, target):
        assert max(abs(a-b) for a,b in zip(actual,target)) < .001, (backend,actual,target)

    def expect_filter(img):
        close(img(50,45), [.25,.5,1])
        close(img(80,45), [1,1,1])
        close(img(110,45), [.0625,.25,1])

    expect_filter(render(volume))
    if backend == "cpu":
        from snapshot import export
        dest = root / "Shot"
        export(root, dest, "--scene", scene)
        source = dest / "scene.gltf"
        doc = json.loads(source.read_text())
        assert "KHR_materials_volume" in doc["extensionsUsed"]
        doc["extensionsRequired"] = ["KHR_materials_volume", "KHR_materials_transmission"]
        medium = doc["materials"][0]["extensions"]["KHR_materials_volume"]
        close(medium["attenuationColor"], [.25,.5,1])
        assert abs(medium["attenuationDistance"] - .45) < 1e-6
        source.write_text(json.dumps(doc))
        run("--scene", source, "--width", width, "--height", height,
            "--quality", "live", "-o", result)
        sample = pfm(result,width,height,3)
        expect_filter(lambda x,y: sample[3*(x+width*y):3*(x+width*y)+3])
        medium["attenuationColor"][1] = 2
        source.write_text(json.dumps(doc))
        run("--scene", source, "-o", result, expect=2)
        for invalid in ("0", "-1", "yellow"):
            scene.write_text("level Lens {" + volume.replace("distance=0.45","distance="+invalid) + "}")
            assert "attenuation_distance" in run("--scene", scene, "-o", result, expect=2)

    wall = render("""
    entity Wall { type=box; pos=0,0,-4; size=8,4.5,0.1; color=0.5,0.5,0.5; roughness=1; }
    entity Sun { type=sun; direction=-1,0,-1; intensity=4; angle=0.001; }
    entity Dye { type=box; pos=2,0,-2; size=1.5,2,0.5; color=1,1,1; transmission=1; ior=1;
                 attenuation_color=0.25,0.5,1; attenuation_distance=0.70710678; }
""")
    r,g,b = wall(80,45)
    assert b > .1
    close([r/b,g/b], [.25,.5])
    inside = render("""
    entity Prism { type=box;size=12,8,3;rot=0,50,0;color=1,1,1;transmission=1;ior=1.5; }
    entity Back { type=box;pos=0,0,-7;size=14,8,0.1;emission=1,0,0; }
    entity Return { type=box;pos=0.96,0,-2.5;size=0.2,1.8,0.9;emission=0,1,0; }
""")
    r, g, b = inside(80,45)
    assert g > .9 and r+b < .001, (r,g,b)


def preview(root):
    # Requesting all AOVs disables the Embree scanline shortcut. Keep the
    # same zero-aperture camera and compare the linear results before grading.
    src = """
    level View {
        entity Lens { type=camera; pos=0,0.8,3; target=0,0.2,0; fov=33; }
        entity Sun { type=sun; direction=0.6,-1,0.25; intensity=2; angle=1.44; }
        entity Panel { type=rect; pos=1,2,2; direction=-0.4,-1,-1; intensity=14; width=1; height=2; }
        entity Glass { type=sphere; pos=0,0.55,0; size=1.1,1.1,1.1; color=0.9,1,1;
                       ior=1.51; transmission=0.98; roughness=0.1;
                       attenuation_color=0.07,0.52,0.98; attenuation_distance=0.8; }
        entity Table { type=box; pos=0,-0.1,0; size=4,0.2,4; roughness=0.56; }
        entity Post { type=box; pos=-0.4,0.5,-0.78; size=0.08,1,0.2; emission=1.4,0.58,0.25; }
    """
    path = root / "View.tnm"
    image = root / "rgb.pfm"
    args = ("--scene", path, "--quality", "live", "--width", 120, "--height", 80, "-o", image)
    for i, layer in enumerate(("", "opacity=0.6;", "pattern=wood;")):
        path.write_text(src + "entity Layer { type=box;pos=0,0,-1.25;size=4,2,0.1;" + layer + "}}")
        run(*args, "--aov-dir", root / f"reference-{i}")
        reference = pfm(image,120,80,3)
        run(*args)
        linear = pfm(image,120,80,3)
        error = sorted(abs(x-y) for x,y in zip(linear,reference))
        assert sum(error)/len(error)<.0001 and error[-30]<.005, (i,error[-1],error[-30])
        if layer:
            assert reference == linear, layer
        else:
            run(*args)
            assert linear == pfm(image,120,80,3)


check({"glass_preview": preview, "glass": glass, "glass_vk": lambda root: glass(root, "vulkan"),
       "glass_compute": lambda root: glass(root, "compute")})
