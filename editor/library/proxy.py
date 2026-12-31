"""Simplify world-space triangles from one Tenon snapshot into self-contained distant models."""
from collections import defaultdict
import ctypes as ct
from functools import lru_cache
import json
import math
import os
from pathlib import Path
import struct

from meshpack import library, validate


class Bounds(ct.Structure):
    _fields_ = [("vertices", ct.c_uint32), ("indices", ct.c_uint32), ("error", ct.c_float),
                ("lo", ct.c_float * 3), ("hi", ct.c_float * 3)]


def load(app):
    lib = library(Path(app))
    lib.tenon_world_proxy.argtypes = [ct.c_char_p, ct.c_size_t, ct.c_uint, ct.c_size_t, ct.c_float,
                                      ct.c_void_p, ct.c_void_p, ct.POINTER(Bounds)]
    lib.tenon_world_proxy.restype = ct.c_int
    lib.tenon_proxy_mean.argtypes = [ct.c_char_p, ct.c_int, ct.POINTER(ct.c_float)]
    lib.tenon_proxy_mean.restype = ct.c_int
    return lib


def encode(value):
    return json.dumps(value, sort_keys=True, allow_nan=False, separators=(",", ":")).encode()


def materials(lib, folder, scene):
    """Preserve PBR factors and collapse texture maps into their linear averages."""
    @lru_cache(None)
    def sample(index, srgb):
        image = scene["textures"][index]["source"]
        path = folder / scene["images"][image]["uri"]
        result = (ct.c_float * 4)()
        if not lib.tenon_proxy_mean(os.fsencode(path), srgb, result):
            raise ValueError(f"Cannot sample {path.name} for distant geometry")
        return list(result)

    def average(info, key, color=True):
        texture = info.pop(key, None)
        return sample(texture["index"], color) if texture else [1.0] * 4

    keys = []
    for original in scene["materials"]:
        material = {k: v for k, v in original.items() if k not in ("normalTexture", "occlusionTexture")}
        pbr = material["pbrMetallicRoughness"] = dict(original["pbrMetallicRoughness"])
        color = average(pbr, "baseColorTexture")
        surface = average(pbr, "metallicRoughnessTexture", False)
        emission = average(material, "emissiveTexture")
        pbr["baseColorFactor"] = [a*b for a, b in zip(pbr["baseColorFactor"], color)]
        pbr["roughnessFactor"] *= surface[1]
        pbr["metallicFactor"] *= surface[2]
        material["emissiveFactor"] = [a*b for a, b in zip(material["emissiveFactor"], emission)]
        keys.append(encode(material))
    return keys


class Model:
    def __init__(self):
        self.views, self.accessors, self.materials, self.draws = [], [], [], []
        self.data = bytearray()
        self.error = 0
        self.triangles = 0

    def view(self, payload, target, **fields):
        self.views.append(dict(buffer=0, byteLength=len(payload), byteOffset=len(self.data),
                               target=target, **fields))
        self.data.extend(payload)
        return len(self.views)-1

    def accessor(self, view, offset, kind, count, dtype=5126, **fields):
        self.accessors.append(dict(bufferView=view, byteOffset=offset, componentType=dtype,
                                   count=count, type=kind, **fields))
        return len(self.accessors)-1

    def append(self, lib, key, raw, stride, ratio, tolerance):
        count = len(raw)//stride
        goal = max(1, math.ceil(count//3*ratio))
        vertices, indices = ct.create_string_buffer(count*24), ct.create_string_buffer(count*4)
        info = Bounds()
        if not lib.tenon_world_proxy(raw, len(raw), stride, goal, tolerance, vertices, indices, ct.byref(info)):
            raise ValueError("Cannot simplify snapshot triangles")
        vb = self.view(vertices[:info.vertices*24], 34962, byteStride=24)
        ib = self.view(indices[:info.indices*4], 34963)
        xyz = self.accessor(vb, 0, "VEC3", info.vertices, min=list(info.lo), max=list(info.hi))
        normal = self.accessor(vb, 12, "VEC3", info.vertices)
        faces = self.accessor(ib, 0, "SCALAR", info.indices, 5125)
        self.draws.append(dict(material=len(self.materials), indices=faces,
                               attributes=dict(POSITION=xyz, NORMAL=normal)))
        self.materials.append(json.loads(key))
        self.triangles += info.indices//3
        self.error = max(self.error, info.error)

    def write(self, path, lib):
        extensions = sorted({ext for item in self.materials for ext in item.get("extensions", {})})
        header = encode(dict(asset=dict(version="2.0", generator="Tenon"), scene=0,
                             extensionsUsed=extensions, materials=self.materials, bufferViews=self.views,
                             buffers=[dict(byteLength=len(self.data))], accessors=self.accessors,
                             scenes=[dict(nodes=[0])], nodes=[dict(mesh=0)],
                             meshes=[dict(primitives=self.draws)]))
        header += b" " * (-len(header) % 4)
        with path.open("xb") as out:
            out.write(struct.pack("<4s4I", b"glTF", 2, len(header)+len(self.data)+28, len(header), 0x4E4F534A))
            out.write(header)
            out.write(struct.pack("<II", len(self.data), 0x004E4942))
            out.write(self.data)
        validate(lib, path)


def bake(lib, folder, scene, keys, parts, path, ratio, tolerance):
    """Merge draws with identical constant materials before simplifying, once per cell."""
    groups = defaultdict(list)
    stride = scene["bufferViews"][0]["byteStride"]
    for part in parts:
        groups[keys[part["material"]]].append(scene["accessors"][part["attributes"]["POSITION"]])
    model = Model()
    with (folder / "scene.bin").open("rb") as src:
        for key, rows in groups.items():
            size = sum(r["count"] * stride for r in rows)
            if size > 128 << 20:
                raise ValueError("One cell material exceeds 128 MiB. Reduce cell size.")
            chunks = []
            for row in rows:
                src.seek(row.get("byteOffset", 0))
                chunks.append(src.read(row["count"] * stride))
            raw = b"".join(chunks)
            if size != len(raw):
                raise ValueError("Incomplete snapshot geometry")
            model.append(lib, key, raw, stride, ratio, tolerance)
    model.write(path, lib)
    return model
