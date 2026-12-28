"""Exercise region/document ownership with independently changing external buffers."""
from ctypes import CDLL, c_char_p, c_int32, c_int64, c_double
import json
from pathlib import Path
import struct
import sys
import tempfile

lib = CDLL(sys.argv[1])
I, L, S = c_int32, c_int64, c_char_p


def bind(name, result, *args):
    call = getattr(lib, "tenon_" + name)
    call.argtypes = args
    call.restype = result
    return call


library = bind("regions_open", L, I, I)
configure = bind("regions_models", I, L, I)
close = bind("regions_close", None, L)
add = bind("regions_add", I, L, I, S)
select = bind("regions_select", I, L)
tick = bind("regions_tick", I, L, I, I)
metric = bind("regions_metric", L, L, I)
read = bind("gltf_open", L, S)
origin = bind("gltf_origin", L, L)
finish = bind("gltf_close", None, L)
part = bind("gltf_select_part", I, L, I, I)
vertex = bind("gltf_component", c_double, L, I, I)

with tempfile.TemporaryDirectory(prefix="tenon-documents-") as temp:
    root = Path(temp)
    gltf = json.dumps({"asset": {"version": "2.0"}, "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "buffers": [{"byteLength": 36, "uri": "test.bin"}],
        "bufferViews": [{"buffer": 0, "byteLength": 36}],
        "accessors": [{"bufferView": 0, "type": "VEC3", "componentType": 5126, "count": 3}]})
    for name in ("a", "b"):
        (root / f"{name}.gltf").write_text(gltf)
    (root / "bad.gltf").write_bytes(b"invalid")
    (root / "pressure.bin").write_bytes(bytes(64000))
    binary = root / "test.bin"

    def write(x):
        binary.write_bytes(struct.pack("<9f", x, 0, 0, 1, 0, 0, 0, 1, 0).ljust(2048, b"\0"))

    def path(name):
        return bytes(root / name)

    def start(kib, external=True):
        handle = library(64, 8)
        assert handle > 0
        assert not configure(handle, -1) and not configure(handle, 262145)
        assert configure(handle, kib)
        for name in ("a.gltf", "b.gltf", "bad.gltf"):
            assert add(handle, 0, path(name)) == 1
        if external:
            assert add(handle, 0, path("test.bin")) == 1
        assert add(handle, 1, path("a.gltf")) == add(handle, 1, path("pressure.bin")) == 1
        assert tick(handle, 0, -1) == 1 and select(handle)
        assert not configure(handle, 0)
        return handle

    def decode(name="a", first=3):
        doc = read(path(name + ".gltf"))
        assert doc > 0 and read(path("b.gltf")) < 0
        key = origin(doc)
        for _ in range(2):
            assert part(doc, 0, 0) == 4 and vertex(doc, 0, 0) == first
        finish(doc)
        assert part(doc, 0, 0) == -1 and origin(doc) == 0
        return doc, key

    write(3)
    h = start(256)
    assert read(path("bad.gltf")) < 0
    doc, key = decode()
    size = metric(h, 20)
    assert size > 2048 and key == doc and metric(h, 18) == 0
    again, reused = decode()
    assert again > doc and key == reused
    assert metric(h, 18) == 1 and metric(h, 19) == size and metric(h, 24) == 9
    assert metric(h, 20) == size <= metric(h, 21)
    assert select(0) and tick(h, 1, -1) == 1
    assert metric(h, 20) == 0 and metric(h, 23) == 1
    write(42)
    assert tick(h, 0, -1) == 1 and select(h)
    assert decode(first=42)[1] != key
    # Documents checked out by the importer may outlive their region owner.
    active = read(path("a.gltf"))
    assert origin(active) > 0
    close(h)
    write(3)
    h = start(256)
    assert part(active, 0, 0) == 4 and vertex(active, 0, 0) == 42
    finish(active)
    assert metric(h, 20) == 0 and decode()[1] != key
    close(h)

    h = start((size + 1023) // 1024)
    sequence = [decode(x)[1] for x in ("a", "b", "b", "a")]
    assert sequence[1] == sequence[2] and sequence[0] != sequence[3]
    assert metric(h, 18) == 1 and metric(h, 22) == 3 and metric(h, 23) == 2
    assert metric(h, 20) == size
    close(h)

    for kib in (0, 1):
        h = start(kib)
        decode()
        decode()
        assert metric(h, 18) == metric(h, 20) == 0
        close(h)

    # An unversioned dependency is read directly on every open.
    h = start(256, external=False)
    assert not decode()[1]
    write(9)
    assert not decode(first=9)[1]
    assert metric(h, 18) == metric(h, 20) == 0
    close(h)
    print("Document bytes", size, "validated leases, external versions and capacity")
