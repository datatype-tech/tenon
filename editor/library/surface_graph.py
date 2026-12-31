"""Validate material programs while building a dependency graph or relocating a project."""
import re

NAME = re.compile(r"[a-zA-Z_][a-zA-Z_0-9]{0,63}")
PATTERNS = {"checker", "noise", "cells", "wave", "radial"}
MAPS = {"albedo": "albedo_map", "mask": "albedo_map", "packed": "metal_rough_map",
        "emissive": "emissive_map"}
OUTPUTS = {"color": "albedo_map", "opacity": "albedo_map", "emission": "emissive_map",
           "roughness": "metal_rough_map", "metallic": "metal_rough_map",
           "height": "normal_map", "occlusion": "occlusion_map"}
UNARY = {"tile", "offset", "rotate", "red", "green", "blue", "invert", "clamp",
         "fract", "smooth", "power"} | PATTERNS | MAPS.keys()
ARITY = {**dict.fromkeys(("value", "uv", "color"), 0), **dict.fromkeys(UNARY, 1),
         **dict.fromkeys(("add", "subtract", "multiply", "min", "max"), 2), "mix": 3, "compose": 3}


def name(text):
    return isinstance(text, str) and NAME.fullmatch(text)


def finite(x, limit=1024):
    return type(x) in (float, int) and -limit <= x <= limit


def parameter(op, row):
    value = row.get("value")
    if op in ("color", "offset"):
        return isinstance(value, list) and len(value) == 3 and all(finite(v) for v in value)
    if op in PATTERNS:
        return finite(value) and 1 <= value <= 256 and int(value) == value
    if op == "power":
        return finite(value) and 0.01 <= value <= 32
    if op in ("value", "tile", "rotate"):
        return finite(value)
    return "value" not in row


def validate(doc):
    data = doc.get("surface_graph")
    if not isinstance(data, dict) or set(data) != {"size", "nodes", "outputs"}:
        raise ValueError("材质图需要 size、nodes 和 outputs")
    if data["size"] not in (32, 64, 128, 256, 512):
        raise ValueError("材质图边长需要 32 至 512 之间的 2 的幂")
    nodes = data["nodes"]
    if not isinstance(nodes, list) or not 1 <= len(nodes) <= 64:
        raise ValueError("材质图需要 1 到 64 个节点")
    inputs = {}
    for row in nodes:
        if not isinstance(row, dict) or row.keys() - {"id", "op", "a", "b", "c", "value", "x", "y"}:
            raise ValueError("材质图节点字段无效")
        key, op = row.get("id"), row.get("op")
        if not name(key) or key in inputs:
            raise ValueError("材质图节点标识无效或重复")
        if not isinstance(op, str) or op not in ARITY or not parameter(op, row):
            raise ValueError(f"节点 {key} 的运算或参数无效")
        if not all(finite(row.get(k, 0), 100000) for k in ("x", "y")):
            raise ValueError(f"节点 {key} 的坐标无效")
        args = set("abc"[:ARITY[op]])
        if row.keys() & set("abc") != args or not all(name(row[k]) for k in args):
            raise ValueError(f"节点 {key} 的输入无效")
        inputs[key] = {row[k] for k in args}
        if op in MAPS and (not doc.get(MAPS[op]) or doc[MAPS[op]].lower().endswith(".tvt")):
            raise ValueError(f"节点 {key} 需要静态贴图 {MAPS[op]}")
    outputs = data["outputs"]
    if not isinstance(outputs, dict) or not outputs or outputs.keys() - OUTPUTS.keys():
        raise ValueError("材质图输出无效")
    for target, key in outputs.items():
        if not name(key) or key not in inputs:
            raise ValueError(f"找不到 {target} 的来源节点")
        slot = OUTPUTS[target]
        if slot in doc and (target in ("height", "occlusion") or doc[slot].lower().endswith(".tvt")):
            raise ValueError(f"输出 {target} 与 {slot} 冲突")
    known = set()
    while inputs:
        ready = {k for k, refs in inputs.items() if refs <= known}
        if not ready:
            raise ValueError("材质图有循环或引用了不存在的输入")
        for key in ready:
            del inputs[key]
        known |= ready
    return outputs
