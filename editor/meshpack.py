"""Pack a self-contained GLB using lossless meshoptimizer buffer streams."""
import argparse
import ctypes as ct
import json
import os
from pathlib import Path
import struct
import tempfile


LIMIT = 256 * 1024**2
NAMES = {"ext": "EXT_meshopt_compression", "khr": "KHR_meshopt_compression"}
SIZES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}


def parse(source):
    if source.suffix.lower() != ".glb" or not 28 <= source.stat().st_size <= LIMIT:
        raise ValueError("expected a self-contained GLB up to 256 MiB")
    data = source.read_bytes()
    magic, version, length, size, kind = struct.unpack_from("<4sIII4s", data)
    if (magic, version, length, kind) != (b"glTF", 2, len(data), b"JSON") or size > len(data) - 28:
        raise ValueError("invalid GLB header")
    document = json.loads(data[20:20+size])
    n, tag = struct.unpack_from("<I4s", data, 20 + size)
    if tag != b"BIN\0" or len(data) != 28 + size + n:
        raise ValueError("expected a JSON chunk and one BIN chunk")
    buffers = document["buffers"]
    if len(buffers) != 1 or "uri" in buffers[0] or not 0 < buffers[0]["byteLength"] <= n:
        raise ValueError("expected a single embedded buffer")
    if any(not image.get("uri", "data:").startswith("data:") for image in document.get("images", [])):
        raise ValueError("embed external images before packing")
    if any(key in document.get("extensionsUsed", []) for key in (*NAMES.values(), "KHR_draco_mesh_compression")):
        raise ValueError("the model already uses compressed meshes")
    return document, data[28+size:]


def library(engine):
    lib = ct.CDLL(str(engine.resolve().parent.parent / "lib/libtenon_native.so"))
    lib.tenon_meshpack.argtypes = [ct.c_int] * 3 + [ct.c_size_t, ct.c_char_p, ct.c_void_p, ct.c_size_t]
    lib.tenon_meshpack.restype = ct.c_size_t
    lib.tenon_gltf_open.argtypes, lib.tenon_gltf_open.restype = [ct.c_char_p], ct.c_int64
    lib.tenon_gltf_close.argtypes, lib.tenon_gltf_close.restype = [ct.c_int64], None
    return lib


def validate(lib, path):
    handle = lib.tenon_gltf_open(os.fsencode(path))
    if handle <= 0:
        raise ValueError(f"Tenon could not import {path.name}")
    lib.tenon_gltf_close(handle)


def encode(lib, data, indices, stride, version):
    args = (indices, version, stride, len(data), data)
    bound = lib.tenon_meshpack(*args, None, 0)
    if not 0 < bound <= LIMIT * 2:
        raise ValueError("invalid compression buffer size")
    output = ct.create_string_buffer(bound)
    size = lib.tenon_meshpack(*args, output, bound)
    if not size:
        raise ValueError("meshoptimizer round-trip failed")
    return output[:size]


def layout(document):
    # Only compress views with an unambiguous scalar-index or element stride.
    # Keep images and sparse overrides as ordinary, aligned buffer payloads.
    indices = {p["indices"] for mesh in document.get("meshes", [])
               for p in mesh["primitives"] if "indices" in p}
    avoid = {image.get("bufferView") for image in document.get("images", [])}
    streams = {}
    for i, accessor in enumerate(document["accessors"]):
        for item in ("indices", "values"):
            avoid.add(accessor.get("sparse", {}).get(item, {}).get("bufferView"))
        if "bufferView" not in accessor:
            continue
        idx = accessor["bufferView"]
        view = document["bufferViews"][idx]
        stride = view.get("byteStride", WIDTHS[accessor["type"]] * SIZES[accessor["componentType"]])
        spec = i in indices, stride
        if streams.setdefault(idx, spec) != spec or not 0 < stride <= 256 or view["byteLength"] % stride:
            avoid.add(idx)
        elif (spec[0] and stride not in (2, 4)) or (not spec[0] and stride % 4):
            avoid.add(idx)
    return {i: spec for i, spec in streams.items() if i not in avoid}


def pack(lib, doc, binary, variant):
    ext = NAMES[variant]
    streams = layout(doc)
    if not streams:
        raise ValueError("no eligible buffer views")
    payload = bytearray()
    expanded = 0
    for i, view in enumerate(doc["bufferViews"]):
        start = view.get("byteOffset", 0)
        raw = binary[start:start+view["byteLength"]]
        if view["buffer"] != 0 or not raw or len(raw) != view["byteLength"] or start < 0:
            raise ValueError("invalid buffer view")
        payload.extend(bytes(-len(payload) % 4))
        if i in streams:
            indices, stride = streams[i]
            stream = encode(lib, raw, indices, stride, int(variant == "khr"))
            view["buffer"] = 1
            view.setdefault("extensions", {})[ext] = {
                "buffer": 0, "byteOffset": len(payload), "byteLength": len(stream), "byteStride": stride,
                "count": len(raw) // stride, "mode": "INDICES" if indices else "ATTRIBUTES",
            }
            expanded += len(raw)
            if expanded > LIMIT:
                raise ValueError("decoded views exceed 256 MiB")
            payload.extend(stream)
        else:
            view["byteOffset"] = len(payload)
            payload.extend(raw)
        if len(payload) > LIMIT:
            raise ValueError("packed data exceeds 256 MiB")
    doc["buffers"].append({"byteLength": doc["buffers"][0]["byteLength"], "extensions": {ext: {"fallback": True}}})
    doc["buffers"][0]["byteLength"] = len(payload)
    for key in ("extensionsUsed", "extensionsRequired"):
        doc.setdefault(key, []).append(ext)
    meta = json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    meta += b" " * (-len(meta) % 4)
    payload.extend(bytes(-len(payload) % 4))
    header = struct.pack("<4sIII4s", b"glTF", 2, 28+len(meta)+len(payload), len(meta), b"JSON")
    return header + meta + struct.pack("<I4s", len(payload), b"BIN\0") + payload, len(streams)


def main():
    parser = argparse.ArgumentParser(prog="tenon meshpack", description=__doc__)
    parser.add_argument("engine", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("source", type=Path)
    parser.add_argument("-o", "--output", type=Path, required=True)
    parser.add_argument("--extension", choices=NAMES, default="khr")
    args = parser.parse_args()
    try:
        dst = args.output
        if dst.exists() or dst.suffix.lower() != ".glb":
            raise ValueError("choose a new .glb output path")
        doc, raw = parse(args.source)
        lib = library(args.engine)
        validate(lib, args.source)
        blob, views = pack(lib, doc, raw, args.extension)
        dst.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=dst.parent) as tmp:
            file = Path(tmp) / "packed.glb"
            file.write_bytes(blob)
            validate(lib, file)
            os.link(file, dst)
        print(f"Tenon meshpack | {NAMES[args.extension]} | {views} streams | "
              f"{args.source.stat().st_size:,} -> {len(blob):,} bytes | {dst}")
    except (OSError, ValueError, TypeError, KeyError, IndexError, AttributeError, OverflowError, struct.error) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
