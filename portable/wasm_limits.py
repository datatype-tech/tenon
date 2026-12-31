"""Enforce browser function limits on final WebAssembly output, including cache hits."""


LIMIT = 1000
HEADER = b"\0asm\1\0\0\0"


def unsigned(stream, end):
    """Read a possibly padded WebAssembly varuint32 within its section."""
    result = 0
    for shift in range(0, 35, 7):
        if stream.tell() >= end:
            break
        data = stream.read(1)
        if not data or (shift == 28 and data[0] > 15):
            break
        result |= (data[0] & 127) << shift
        if data[0] < 128:
            return result
    raise ValueError("Invalid WebAssembly section length or count")


def signatures(stream, end):
    """Inspect the scalar, SIMD and reference types emitted by the WASI toolchain."""
    count = unsigned(stream, end)
    for index in range(count):
        if stream.tell() >= end or stream.read(1) != b"\x60":
            raise ValueError("Expected a WebAssembly function type")
        for field in ("parameters", "returns"):
            size = unsigned(stream, end)
            if size > LIMIT:
                raise ValueError(f"WebAssembly function type {index} has {size} {field}, "
                                 f"browser limit {LIMIT}. Pass large values through a Bid interface.")
            if stream.tell() + size > end or any(t not in b"\x7f\x7e\x7d\x7c\x7b\x70\x6f" for t in stream.read(size)):
                raise ValueError("Unsupported WebAssembly value type")
    if stream.tell() != end:
        raise ValueError("Invalid WebAssembly type section")


def check_signatures(path):
    """Skip code, embedded assets and custom sections without loading the player into memory."""
    with path.open("rb") as stream:
        length = stream.seek(0, 2)
        stream.seek(0)
        if stream.read(8) != HEADER:
            raise ValueError(f"Invalid WebAssembly player {path.name}")
        while stream.tell() < length:
            kind = stream.read(1)
            size = unsigned(stream, length)
            end = stream.tell() + size
            if end > length:
                raise ValueError(f"Truncated WebAssembly player {path.name}")
            if kind == b"\x01":
                signatures(stream, end)
                return
            if kind != b"\x00":
                break
            stream.seek(end)
    raise ValueError(f"No function types in WebAssembly player {path.name}")
