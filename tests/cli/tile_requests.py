"""Track which channel requested each virtual image, with bounded deterministic output."""
import ctypes as ct
import json

from common import EXE, check
from stream_links import build


def inspect(root):
    build(root, True)
    api = ct.CDLL(str(EXE.parent.parent / "lib/libtenon_native.so"))
    integer, handle = ct.c_int32, ct.c_int64

    def bind(name, result, *args):
        fn = getattr(api, "tenon_texture_" + name)
        fn.argtypes, fn.restype = args, result
        return fn

    attach = bind("stream", integer, handle, integer, integer, ct.c_char_p)
    route = bind("route", integer, handle, integer, integer, integer)
    demand = bind("demand", integer, handle, integer, integer)
    advance = bind("advance", integer, handle, integer, integer)
    images = api.tvt_probe
    images.argtypes, images.restype = [handle, ct.c_char_p], ct.c_bool
    buffer = ct.create_string_buffer(8192)
    atlas = bind("create", handle)()
    assert atlas > 0

    def read():
        assert images(atlas, buffer) and len(buffer.value) < 8192
        record = json.loads(buffer.value)
        assert len(record["maps"]) == 1 and record["omitted"] == 0
        return record["maps"][0]

    try:
        assert attach(atlas, 9, 0, bytes(root / "Color.tvt"))
        assert attach(atlas, 1, 2, bytes(root / "Color.tvt"))
        assert read()["requests"] == []
        assert route(atlas, 255, 0, 9) and route(atlas, 255, 2, 1)
        assert demand(atlas, 255, 8192) and demand(atlas, 255, 123)
        assert read()["requests"] == []
        assert advance(atlas, 512, 1)
        seen = read()
        assert seen["requests"] == [[255, 0, 9, 8192], [255, 2, 1, 8192]]
        assert route(atlas, 255, 0, -1) and route(atlas, 255, 2, -1)
        assert read() == seen
        assert advance(atlas, 512, 1) and read()["requests"] == []
        for material in reversed(range(256)):
            if material != 9:
                assert route(atlas, material, 0, 9)
            assert demand(atlas, material, 32 + material)
        assert advance(atlas, 512, 1)
        top = read()
        assert top["requests"] == [[n, 0, 9, n + 32] for n in reversed(range(248, 256))]
        assert top["extraRequests"] == 249
        assert demand(atlas, 1, 240)
        assert advance(atlas, 512, 1)
        last = read()
        assert last["requests"] == [[1, 0, 9, 240], [1, 2, 1, 240]]
        assert last["extraRequests"] == 0
        assert not demand(atlas, 1, 8193)
        assert advance(atlas, 512, 1) and read()["requests"] == []
    finally:
        bind("release", None, handle)(atlas)


if __name__ == "__main__":
    check({"tile_requests": inspect})
