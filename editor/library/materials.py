"""Material dependencies are relative to the JSON, even in a prefab or world."""
import json
import math

from .dependencies import read
from .document import local
from .recipes import unique
from .surface_graph import validate as graph_outputs

EXT = ".material.json"
MAPS = {"albedo_map", "metal_rough_map", "normal_map", "occlusion_map", "opacity_map", "emissive_map"}
UNIT = {"occlusion_strength", "metallic", "roughness", "transmission", "amount", "cutoff", "opacity"}
VECTORS = {"color", "tint", "attenuation_color", "emission", "mip_focus"}
LIMITS = {"normal_scale": (0, 32), "ior": (1, 4), "attenuation_distance": (1e-6, 1e38),
          "mip_feedback": (0, 1), "mip_pixels": (0, 8192), "mip_kib": (1, 131072), "mip_blocks": (1, 256)}
TAGS = {"pattern": {"none", "tile", "wood", "stone", "strata", "moss"}, "alpha": {"opaque", "blend", "mask"}}


def number(value, low, high):
    return type(value) in (int, float) and low <= value <= high and math.isfinite(value)


def valid(key, value):
    if key in MAPS:
        return (isinstance(value, str) and value and not any(ord(c) < 32 or ord(c) == 127 for c in value)
                and len(value.encode()) <= 4095 and "//" not in value)
    if key in VECTORS:
        limit = 10000 if key == "emission" else 1
        return isinstance(value, list) and len(value) == 3 and all(number(v, 0, limit) for v in value)
    if key in UNIT:
        return number(value, 0, 1)
    if key == "scale":
        return number(value, 0, 10000) and value > 0
    if key in LIMITS:
        return number(value, *LIMITS[key]) and (not key.startswith("mip_") or value == int(value))
    if key in TAGS:
        return isinstance(value, str) and value in TAGS[key]
    return False


def inspect(path):
    raw = read(path)
    if len(raw.encode()) > 65536:
        raise ValueError("材质文件超过 64 KiB")
    doc = json.loads(raw, object_pairs_hook=unique)
    if not isinstance(doc, dict) or not number(doc.get("version"), 1, 1):
        raise ValueError("材质文件需要 version 1")
    if "parent" in doc:
        parent = doc["parent"]
        if doc.keys() - MAPS - {"version", "parent", "params"} or not valid("albedo_map", parent) or not parent.endswith(EXT):
            raise ValueError("实例需指定 .material.json 父材质，可覆盖参数和静态贴图")
        for key in MAPS.intersection(doc):
            if not valid(key, doc[key]) or doc[key].lower().endswith(".tvt"):
                raise ValueError(f"{key} 需要静态贴图")
        if "params" in doc and not isinstance(doc["params"], dict):
            raise ValueError("材质实例 params 必须是对象")
        return doc
    for key, value in doc.items():
        if key not in ("version", "surface_graph") and not valid(key, value):
            raise ValueError(f"材质属性无效 {key}")
    relationships(doc)
    return doc


def relationships(doc):
    """Check the final slot dependencies after applying a sparse parameter layer."""
    outputs = graph_outputs(doc) if "surface_graph" in doc else {}
    for factor, slot, output in (("normal_scale", "normal_map", "height"),
                                 ("occlusion_strength", "occlusion_map", "occlusion")):
        if factor in doc and slot not in doc and output not in outputs:
            raise ValueError(f"{factor} 需要 {slot}")
    if "opacity_map" in doc and "albedo_map" not in doc:
        raise ValueError("透明度贴图需要基础色贴图")
    if "attenuation_color" in doc and "attenuation_distance" not in doc:
        raise ValueError("透光色需要参考厚度")
    if (any(k.startswith("mip_") for k in doc)
            and not any(doc.get(k, "").lower().endswith(".tvt") for k in MAPS - {"opacity_map"})):
        raise ValueError("流送参数需要 TVT 贴图")


PARAMETERS = UNIT | {"color", "tint", "emission", "ior", "scale", "alpha", "normal_scale",
                     "attenuation_color", "attenuation_distance"}


def instance(parent, raw):
    """Check authored constants against the saved graph, without baking its textures."""
    from .surface_graph import parameter
    if not isinstance(raw, str) or len(raw.encode()) > 16384:
        raise ValueError("material_params 需要 16 KiB 以内的 JSON 文本")
    patch = json.loads(raw, object_pairs_hook=unique)
    if not isinstance(patch, dict) or not patch:
        raise ValueError("material_params 需要非空对象")
    result = dict(parent)
    for key, value in patch.items():
        if key == "nodes":
            if not isinstance(value, dict) or not 1 <= len(value) <= 64:
                raise ValueError("材质实例需要 1 到 64 个节点参数")
            nodes = {n["id"]: n["op"] for n in parent.get("surface_graph", {}).get("nodes", [])}
            for name, arg in value.items():
                op = nodes.get(name)
                if op not in ("color", "value") or not parameter(op, {"value": arg}):
                    raise ValueError(f"无法覆盖材质常量 {name}")
            graph = parent["surface_graph"]
            result["surface_graph"] = dict(graph, nodes=[
                dict(n, value=value[n["id"]]) if n["id"] in value else n for n in graph["nodes"]])
        elif key not in PARAMETERS or not valid(key, value):
            raise ValueError(f"无效的材质实例参数 {key}")
        else:
            result[key] = value
    relationships(result)
    return result


def declaration(graph, file, base, name, node, lines, shift):
    """Keep the reference edge even when an override is stale, so the artist can find its parent."""
    from bisect import bisect_right
    props = node["values"]
    if "material_file" not in props and "material_params" not in props:
        return
    source = props.get("material_file")
    field = "material_params" if "material_params" in props else "material_file"
    line = bisect_right(lines, node["spans"][field][0]) + 1 - shift
    try:
        if not isinstance(source, str) or not source.endswith(EXT) or props.get("type") != "material":
            raise ValueError("材质引用需要 type=material 和 .material.json 文件")
        conflicts = (MAPS | UNIT | VECTORS | LIMITS.keys() | TAGS.keys() | {"scale", "surface_graph"}) & props.keys()
        if conflicts:
            raise ValueError("引用材质不能直接指定 " + ", ".join(sorted(conflicts)))
        if "material_params" in props:
            path = local(graph.assets, base, source)
            instance(resolved(graph, path), props["material_params"])
    except (ValueError, OSError, RecursionError) as error:
        graph.problem(file, f"{name} {error}", line)


def document(graph, file):
    if file not in graph.material_docs:
        graph.material_docs[file] = inspect(file)
    return graph.material_docs[file]


def resolved(graph, file):
    """Keep authored edges separate from inherited map names. No instance may mask invalid ancestors."""
    seen, layers = set(), []
    while True:
        if file in seen:
            raise ValueError(f"材质循环引用 {file.name}")
        if len(seen) > 8:
            raise ValueError("材质继承超过 8 层")
        seen.add(file)
        doc = document(graph, file)
        if "parent" not in doc:
            break
        layers.append((file, doc))
        file = local(graph.assets, file.parent, doc["parent"])
    for owner, layer in reversed(layers):
        for key in MAPS.intersection(layer):
            if key not in doc or doc[key].lower().endswith(".tvt"):
                raise ValueError(f"父材质缺少静态贴图 {key}")
            local(graph.assets, owner.parent, layer[key])
            doc = dict(doc, **{key: layer[key]})
        if "params" in layer:
            raw = json.dumps(layer["params"], ensure_ascii=False, separators=(",", ":"), allow_nan=False)
            doc = instance(doc, raw)
    return doc


def index(graph, file):
    authored = document(graph, file)
    if "parent" in authored:
        graph.link(file, local(graph.assets, file.parent, authored["parent"]), "parent")
        resolved(graph, file)
    for key, name in authored.items():
        if key in MAPS:
            graph.link(file, local(graph.assets, file.parent, name), key)


def rewrite(view, name):
    if not view.after(name).name.endswith(EXT):
        raise ValueError("移动材质请保留 .material.json 后缀")
    doc = inspect(view.root / name)
    changed = False
    for key in (MAPS | {"parent"}).intersection(doc):
        value = view.relative(name, doc[key])
        if value != doc[key]:
            changed = True
            doc[key] = value
    if changed:
        data = (json.dumps(doc, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()
        if len(data) > 65536:
            raise ValueError("移动后材质文件超过 64 KiB")
        view.write(view.after(name), data)
