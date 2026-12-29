"""Instrument an IDE-only copy of a Bid game. Never write the real source tree."""
import hashlib
import json
from pathlib import Path
import re

MAX_SITES = 16384
KINDS = {"number": "real", "integer": "whole", "bool": "flag", "string": "text"}
LABEL = re.compile(r"[a-zA-Z_][a-zA-Z_0-9]*(?:\.[a-zA-Z_][a-zA-Z_0-9]*){0,7}")
CALL = 'import("tenon.engine.debug.source_probe").'
HELPER = """private var ffi=import("std.native");
var enter(id)=>ffi.call("tenon_debug_enter","i32(i32)",id)==1;
var stop(id)=>ffi.call("tenon_debug_stop","i32(i32)",id);
var text(key,x)=>ffi.call("tenon_debug_text","i32(str,str)",key,x);
var whole(key,x)=>ffi.call("tenon_debug_whole","i32(str,i64)",key,x);
var real(key,x)=>ffi.call("tenon_debug_real","i32(str,f64)",key,double(x));
var flag(key,x)=>ffi.call("tenon_debug_flag","i32(str,i32)",key,x ? 1 : 0);
"""


def parts(item, count):
    if not isinstance(item, list) or len(item) != count:
        raise ValueError("Invalid Bid debugger record")
    return item


def injected(index, values):
    if not values:
        return f"{CALL}stop({index});".encode()
    code = f"if({CALL}enter({index})){{"
    seen = set()
    for field in values:
        name, kind = parts(field, 2)
        if (not isinstance(name, str) or len(name) > 96 or not LABEL.fullmatch(name) or name in seen
                or not isinstance(kind, str) or kind not in KINDS):
            raise ValueError("Expected a Bid field and scalar type")
        seen.add(name)
        code += f'{CALL}{KINDS[kind]}("{name}",{name});'
    return (code + f"{CALL}stop({index});}}").encode()


def instrument(root, plan):
    """Offsets are UTF-8 byte offsets in normalized LF source, digest locked."""
    if not isinstance(plan, dict) or not isinstance(plan.get("files"), list):
        raise ValueError("Expected a Bid debug plan")
    stops = plan.get("stops")
    if not isinstance(stops, list) or not 1 <= len(stops) <= 128:
        raise ValueError("Expected 1 to 128 Bid breakpoints")
    watches, settings = {}, []
    for group in stops:
        site, watch, skip, values = parts(group, 4)
        if (type(site) is not int or site < 1 or site in watches or type(watch) is not bool
                or type(skip) is not int or not 0 <= skip <= 1000000 or not isinstance(values, list)
                or len(values) > 12):
            raise ValueError("Invalid Bid breakpoint")
        watches[site] = values
        settings.append([site, watch, skip])
    changed, index = set(), 0
    for record in plan["files"]:
        name, digest, offsets = parts(record, 3)
        if (not isinstance(name, str) or not name.endswith(".bid") or "\\" in name
                or any(not p or p.startswith(".") for p in name.split("/"))
                or not isinstance(offsets, list) or not offsets or index + len(offsets) > MAX_SITES):
            raise ValueError("Invalid Bid debug source")
        src = root / name
        if src.resolve() != src or src in changed or not src.is_file():
            raise ValueError("Expected a project source file")
        changed.add(src)
        source = src.read_bytes().decode("utf-8-sig").replace("\r\n", "\n").encode()
        if hashlib.sha256(source).hexdigest() != digest:
            raise ValueError(f"{name} changed since the breakpoint list was created. Refresh and rebuild")
        output = bytearray()
        previous = -1
        for offset in offsets:
            if (type(offset) is not int or not previous < offset < len(source)
                    or source[offset] & 0xc0 == 0x80):
                raise ValueError("Invalid statement position")
            index += 1
            output.extend(source[max(0, previous):offset])
            output.extend(injected(index, watches.get(index)))
            previous = offset
        output.extend(source[previous:])
        src.write_bytes(output)
    if max(watches) > index:
        raise ValueError("Bid breakpoint outside source")
    helper = root / ".tenon/sdk/engine/debug/source_probe.bid"
    with helper.open("x", encoding="utf8") as out:
        out.write(HELPER)
    return settings


def attach(sdk, out, settings):
    # The normal Web player, including standalone and scene previews, has
    # no debugger imports, probe tables, script data, or extra unwind path.
    runtime = (sdk / "editor/ide/suspend.js").read_text()
    player = out / "player.js"
    text = player.read_text()
    replacements = {
        "const host = {": """const debugLines = suspend(canvas, () => engine, () => stack, () => {
    frameStart = performance.now();
    advance.reset();
    engine.asyncify_start_rewind(stack);
    run();
}, fail, """ + json.dumps(settings) + """);
const host = {
    ...debugLines.imports,""",
        "engine.asyncify_stop_unwind();": "engine.asyncify_stop_unwind();\n    if (debugLines.waiting()) return;",
    }
    for old, new in replacements.items():
        if text.count(old) != 1:
            raise ValueError("The installed Web player and debugger versions differ")
        text = text.replace(old, new)
    player.write_text(text + "\n" + runtime)
