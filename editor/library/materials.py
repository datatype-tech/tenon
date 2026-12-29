"""Material dependencies are relative to the JSON, even in a prefab or world."""
import json
import math

from .dependencies import read
from .document import local
from .recipes import unique

EXT = ".material.json"
MAPS = {"albedo_map", "metal_rough_map", "normal_map", "occlusion_map", "opacity_map", "emissive_map"}
UNIT = {"occlusion_strength", "metallic", "roughness", "transmission", "amount", "cutoff", "opacity"}
VECTORS = {"color", "tint", "attenuation_color", "emission", "mip_focus"}
LIMITS = {"normal_scale": (0, 32), "ior": (1, 4), "attenuation_distance": (1e-6, 1e38),
          "mip_pixels": (0, 8192), "mip_kib": (1, 131072), "mip_blocks": (1, 256)}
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
    for key, value in doc.items():
        if key != "version" and not valid(key, value):
            raise ValueError(f"材质属性无效 {key}")
    for factor, slot in (("normal_scale", "normal_map"), ("occlusion_strength", "occlusion_map")):
        if factor in doc and slot not in doc:
            raise ValueError(f"{factor} 需要 {slot}")
    if "opacity_map" in doc and "albedo_map" not in doc:
        raise ValueError("透明度贴图需要基础色贴图")
    if "attenuation_color" in doc and "attenuation_distance" not in doc:
        raise ValueError("透光色需要参考厚度")
    if (any(k.startswith("mip_") for k in doc)
            and not any(doc.get(k, "").lower().endswith(".tvt") for k in MAPS - {"opacity_map"})):
        raise ValueError("流送参数需要 TVT 贴图")
    return doc


def index(graph, file):
    for key, name in inspect(file).items():
        if key in MAPS:
            graph.link(file, local(graph.assets, file.parent, name), key)


def rewrite(view, name):
    if not view.after(name).name.endswith(EXT):
        raise ValueError("移动材质请保留 .material.json 后缀")
    doc = inspect(view.root / name)
    changed = False
    for key in MAPS.intersection(doc):
        value = view.relative(name, doc[key])
        if value != doc[key]:
            changed = True
            doc[key] = value
    if changed:
        data = (json.dumps(doc, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()
        if len(data) > 65536:
            raise ValueError("移动后材质文件超过 64 KiB")
        view.write(view.after(name), data)
