import struct
from assets import glb, mesh
from common import check, pfm, run


def actor(path, bad=None):
    doc, raw = mesh()
    data = bytearray(raw)

    def view(payload):
        data.extend(bytes(-len(data) % 4))
        doc["bufferViews"].append(dict(buffer=0, byteOffset=len(data), byteLength=len(payload)))
        data.extend(payload)
        return len(doc["bufferViews"]) - 1

    def add(dim, values, kind="f"):
        width = {"SCALAR": 1, "VEC3": 3, "VEC4": 4, "MAT4": 16}[dim]
        block = struct.pack("<" + str(len(values)) + kind, *values)
        doc["accessors"].append(dict(bufferView=view(block), type=dim, count=len(values)//width,
                                     componentType=5126 if kind == "f" else 5121))
        return len(doc["accessors"])-1

    doc["nodes"][0] = {"mesh": 0, "skin": 0, "name": "Cloth"}
    doc["nodes"][2] = {"children": [0, 4, 5]}
    doc["nodes"].extend([{"name": "Base"}, {"name": "Tip"}])
    body = doc["meshes"][0]
    body.update(weights=[0], extras={"targetNames": ["Smile"]})
    part = body["primitives"][0]
    joint = 9 if bad == "joint" else 1
    part["attributes"].update(JOINTS_0=add("VEC4", [0, joint, 0, 0]*4, "B"),
                              WEIGHTS_0=add("VEC4", [0.25, 0.75, 0, 0]*4))
    identity = [int(i % 5 == 0) for i in range(16)]
    doc["skins"] = [dict(joints=[4, 5], inverseBindMatrices=add("MAT4", identity*2))]
    sparse = dict(count=4, indices=dict(bufferView=view(bytes(range(4))), componentType=5121),
                  values=dict(bufferView=view(struct.pack("<12f", *([0, 0.5, 0]*4)))))
    part["targets"] = [{"POSITION": len(doc["accessors"])}]
    doc["accessors"].append(dict(type="VEC3", count=4, componentType=5126, sparse=sparse))
    doc["animations"] = []
    times = add("SCALAR", [0, 0 if bad == "time" else 1])
    for mode in ("LINEAR", "STEP", "CUBICSPLINE"):
        keys = [0, 1] if mode != "CUBICSPLINE" else [0, 0, 0, 0, 1, 0]
        pos = add("VEC3", [x for t in keys for x in [t, 0, 0]])
        values = add("SCALAR", keys)
        samplers = [dict(input=times, output=v, interpolation=mode) for v in [pos, values]]
        channels = [dict(sampler=0, target=dict(node=5, path="translation")),
                    dict(sampler=1, target=dict(node=0, path="weights"))]
        doc["animations"].append(dict(name=mode, samplers=samplers, channels=channels))
    doc["buffers"][0]["byteLength"] = len(data)
    path.write_bytes(glb(doc, bytes(data)))


def motion(root, backend="cpu"):
    model = root/"Skin.glb"
    actor(model)
    text = run("--scene", model, "--list-clips", directory=root)
    assert "3 clips" in text and "Smile" in text and "2 joints" in text, text
    assert not (root/"tenon.png").exists()
    for name, dx, dy in (("LINEAR", -6, 4), ("STEP", 0, 0), ("CUBICSPLINE", -6, 4)):
        args = ("--scene", model, "--clip", name, "--fps", 2, "--frames", 2, "--width", 64,
                "--height", 64, "--no-denoise", "--spp", 1, "--bounces", 0,
                "--aov-dir", root / name, "-o", root/"frame.png")
        run(*args, backend=backend, allow_skip=True)
        vec = pfm(root/name/"motion.pfm", 64, 64, 3)
        mask = pfm(root/name/"id.pfm", 64, 64, 1)
        occupied = [i for i, x in enumerate(mask) if x]
        assert len(occupied) == 256
        assert min(i % 64 for i in occupied) == 24-dx and min(i//64 for i in occupied) == 24+dy
        assert max(abs(vec[i*3]-dx)+abs(vec[i*3+1]-dy) for i in occupied) < 1e-4
    run("--scene", model, "--clip", "missing", expect=2)
    for bad in ("joint", "time"):
        actor(model, bad)
        run("--scene", model, "--list-clips", expect=2)


def ensemble(root, backend="cpu"):
    actor(root/"Skin.glb")
    src = root/"Duet.tnm"
    text = """level Duet {
        entity Camera { type=camera; pos=0,0,4; target=0,0,0; ortho=4; }
        entity West { type=model; pos=-2,0,0; src="Skin.glb"; clip=LINEAR; loop=false; }
        entity East { type=model; pos=2,0,0; src="Skin.glb"; clip=LINEAR; offset=0.5; speed=-1; }
        entity Rest { type=model; pos=0,-1,0; src="Skin.glb"; }
        entity Rest2 { type=model; pos=0,1,0; src="Skin.glb"; }
    }"""
    src.write_text(text)
    listing = run("--scene", src, "--list-clips", directory=root)
    assert "2 animated actors" in listing and "* West/LINEAR" in listing and "East/STEP" in listing
    for clip, left, right in (("", (-6, 4), (6, -4)), ("West/STEP", (0, 0), (6, -4)),
                              ("East/STEP", (-6, 4), (0, 0)), ("bind", (0, 0), (0, 0))):
        args = ("--clip", clip) if clip else ()
        run("--scene", src, "--width", 128, "--height", 64, "--frames", 2, "--fps", 2,
            "--spp", 1, "--no-denoise", "--bounces", 0, "--aov-dir", root,
            "-o", root/"duet.png", *args, backend=backend, allow_skip=True)
        vec = pfm(root/"motion.pfm", 128, 64, 3)
        mask = pfm(root/"id.pfm", 128, 64, 1)
        occupied = [i for i, x in enumerate(mask) if x]
        assert len(occupied) == 1024 and len(set(mask)) == 5
        for i in occupied:
            x = i % 128
            dx, dy = left if x < 48 else right if x >= 80 else (0, 0)
            assert abs(vec[i*3]-dx)+abs(vec[i*3+1]-dy) < 1e-4, (clip, i, vec[i*3:i*3+2])
    run("--scene", src, "--clip", "West/missing", expect=2)
    for bad in ("speed=123", "clip=Unknown", "loop=1", "offset=-2", "lod=1"):
        src.write_text(text.replace("clip=LINEAR; loop=false", bad, 1))
        run("--scene", src, "--list-clips", expect=2)


check({"motion": motion, "motion_vk": lambda root: motion(root, "vulkan"),
       "ensemble": ensemble, "ensemble_vk": lambda root: ensemble(root, "vulkan")})
