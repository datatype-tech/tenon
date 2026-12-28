"""Compare every frame of a camera path against dense PBR maps."""
import json
import shutil
import subprocess

from common import EXE, ROOT, check, run


CAMERAS = {
    "Close": "pos=0.35,-0.36,0.37; target=0.35,-0.36,0; fov=16;",
    "Repeat": "pos=0,-0.005,0.37; target=0,-0.005,0; fov=16;",
    "Side": "pos=0.41,-0.37,0.36; target=0.33,-0.4,0; fov=18;",
    "Ortho": "pos=-0.33,0.51,2.1; target=-0.33,0.51,0; ortho=0.14;",
    "Floor": "pos=0.24,0.32,-0.35; target=0.32,0,-0.35; up=0,0,-1; fov=18;",
    "Turn": "pos=0.31,-0.37,0.40; target=0.32,-0.37,0; fov=24;",
    "Spin": "pos=0.35,-0.30,0.40; target=0.30,-0.3,0; fov=21;",
    "Wide": "pos=0.11,0.15,1.01; target=0.22,0.21,0; fov=48;",
}


def shots(root, backend):
    source = ROOT / "samples/meridian/assets/mossy_cobblestone"
    for key in ("Diffuse", "nor_gl", "arm"):
        jpg = shutil.copy(source / (key+".jpg"), root)
        space = "srgb" if key == "Diffuse" else "linear"
        subprocess.run([EXE, "mipmap", jpg, "--tiles", "--space", space, "-o", root/(key+".tvt")],
                       check=True, timeout=30)

    for name, camera in CAMERAS.items():
        frames = 6 if name == "Turn" else 5 if name == "Wide" else 2
        sequence = {}
        for tex in ("jpg", "tvt"):
            size = "3,0.02,3" if name == "Floor" else "3,3,0.02"
            opts = "mip_kib=17000; mip_blocks=256;" if tex == "tvt" else ""
            rot = "rot=0,0,32;" if name == "Spin" else ""
            scene = root / "Moss.tnm"
            scene.write_text(f"""level Moss {{
                entity Lens {{ type=camera; {camera} }}
                entity Sun {{ type=sun; direction=0.32,-0.81,-0.41; color=1.72,1.61,1.11; }}
                entity Wall {{ type=box; size={size}; {rot} color=1,1,1; scale=1; roughness=1;
                            albedo_map="Diffuse.{tex}"; normal_map="nor_gl.{tex}"; metal_rough_map="arm.{tex}";
                            occlusion_map="arm.{tex}"; {opts} }}
            }}""")
            series = sequence[tex] = root / (name + "-" + tex)
            series.mkdir()
            trace = series.with_suffix(".json")
            motion = ["--orbit", 36, "--fps", 12] if name == "Turn" else []
            run("--scene", scene, "--trace", trace, "--width", 189, "--height", 105, "--no-denoise",
                "--spp", 1, "--bounces", 0, "--frames", frames, "--anisotropy", 4, "-o", series.with_suffix(".pfm"),
                "--sequence", series, *motion, backend=backend, allow_skip=True)
        mips = [e["args"]["mips"] for e in json.loads(trace.read_bytes())["traceEvents"] if e["name"] == "trace"]
        assert len(mips) == frames and all(not m["tilePending"] and not m["failed"] for m in mips), (name, mips)
        assert max(m["tiles"] for m in mips) <= (96 if name in ("Close", "Wide") else 256), (name, mips)
        print(name, [m["tiles"] for m in mips], max(m["bytes"] for m in mips))
        for k in range(frames):
            a, b = [(p / f"frame_{k:06d}.pfm").read_bytes() for p in sequence.values()]
            assert a == b, (name, k, mips[k])


check({"tex_motion": lambda p: shots(p, "cpu"), "tex_motion_compute": lambda p: shots(p, "compute"),
       "tex_motion_vk": lambda p: shots(p, "vulkan")})
