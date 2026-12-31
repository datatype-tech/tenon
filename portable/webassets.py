"""Optionally share immutable payloads across Wasm variants and games on a web host."""
from hashlib import sha256
import json
import os

LARGE = 192 * 1024
LIMIT = 4 * 1024 * 1024


def collect(args, level):
    if args.target != "web" or not args.release or level is not None:
        return None
    mode = os.environ.get("TENON_WEB_BUNDLES", "0")
    if mode not in ("0", "1"):
        raise ValueError("TENON_WEB_BUNDLES must be 0 or 1")
    return [] if mode == "1" else None


def batches(slots):
    """Keep large textures and fonts reusable. Aggregate small files without their zero padding."""
    small, size = [], 0
    for start, length in slots:
        if length < LARGE:
            if length + size > LIMIT:
                yield small
                small, size = [], 0
            if length:
                small.append((start, length))
                size += length
        else:
            for offset in range(0, length, LIMIT):
                yield [(start + offset, min(length - offset, LIMIT))]
    if small:
        yield small


def prepare(work, slots):
    """Record scatter destinations inside the module. All variants use the same zero-initialized arena."""
    source = work / "assets.bin"
    length = source.stat().st_size
    if not slots or length < LARGE:
        return 0
    entries = []
    pages = work / "pages"
    pages.mkdir(exist_ok=True)
    with source.open("rb") as data:
        for batch in batches(slots):
            block = bytearray()
            for start, size in batch:
                data.seek(start)
                part = data.read(size)
                if len(part) != size:
                    raise ValueError("Truncated Web asset pack")
                block.extend(part)
            digest = sha256(block).hexdigest()
            (pages / (digest + ".tnb")).write_bytes(block)
            entries.append([digest, len(block), batch])
    if not entries:
        return 0
    text = json.dumps([length, entries], separators=(",", ":"))
    if len(text) > 1024 * 1024:
        raise ValueError("Web bundle index exceeds 1 MiB")
    with (work / "index.c").open("a") as code:
        code.write('__attribute__((export_name("tenon_bundles"))) const char* tenon_bundles(void) {\n')
        code.write('    return ' + json.dumps(text) + ';\n}\n')
        code.write('__attribute__((export_name("tenon_arena"))) const unsigned char* tenon_arena(void) {\n')
        code.write('    return port_data;\n}\n')
    (work / "assets.s").write_text(f""".section .bss.port_data,"",@
.globl port_data
.p2align 4
.type port_data,@object
port_data:
.skip {length}
.size port_data,{length}
""")
    count = len(set(row[0] for row in entries))
    print(f"Tenon  web  {count} shared asset blocks  {length:,} bytes", flush=True)
    return length
