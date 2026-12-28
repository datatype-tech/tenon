"""Expand authoring tiles into the set of sublevels visible from each region."""
import math
from pathlib import PurePosixPath
import re


def number(value, low=-1e9):
    return type(value) in (int, float) and low <= value <= 1e9


def level_path(level, name):
    if not isinstance(level, str) or not level.isprintable() or len(level.encode()) > 4095:
        raise ValueError(f"Invalid layer level for {name}")
    key = PurePosixPath(level)
    if (key.is_absolute() or ".." in key.parts or str(key) != level or key.suffix != ".tnm"
            or ":" in level or "\\" in level):
        raise ValueError(f"Invalid layer level {level!r}")


def entries(layers, tiles=False):
    cap = 4096 if tiles else 64
    if not isinstance(layers, list) or len(layers) > cap:
        raise ValueError(f"Expected a list with up to {cap} layers")
    fields = {"name", "level", "pos"}
    if tiles:
        fields.update(("radius", "far", "far_radius"))
    names = set()
    for item in layers:
        if not isinstance(item, dict) or set(item) - fields:
            raise ValueError("Invalid layer options")
        name = item.get("name")
        if (not isinstance(name, str) or not re.fullmatch("[a-zA-Z_][a-zA-Z_0-9]*", name)
                or "__" in name or name == "Game" or name in names):
            raise ValueError(f"Invalid or duplicate layer name {name!r}")
        names.add(name)
        pos = item.get("pos", [0, 0, 0])
        if not isinstance(pos, list) or len(pos) != 3 or not all(number(n) for n in pos):
            raise ValueError(f"Invalid layer position {name}")
        if tiles and (not number(item.get("radius"), 0) or not item["radius"]):
            raise ValueError(f"Expected a positive tile radius for {name}")
        if tiles and ("far" in item or "far_radius" in item):
            if not number(item.get("far_radius")) or item["far_radius"] <= item["radius"]:
                raise ValueError(f"Expected a larger far radius for {name}")
            level_path(item.get("far"), name)
        level_path(item.get("level"), name)
    return layers


def check(row):
    name = row.get("name")
    if not isinstance(name, str) or not name:
        raise ValueError("Expected a region name")
    x, z, radius = row.get("x", 0), row.get("z", 0), row.get("radius")
    if not number(x) or not number(z) or not number(radius, 0) or not radius:
        raise ValueError(f"Invalid region bounds {name}")
    return x, z, radius


def validate(layouts, main, layers):
    used = set(layouts.get(main, {}))
    for name, key in layers:
        if name in used:
            raise ValueError(f"Duplicate entity {name} in {main}")
        used.add(name)
        for child, kind in layouts.get(key, {}).items():
            if child == "Game":
                continue
            full = name + "__" + child
            if kind in ("camera", "sky"):
                raise ValueError(f"Keep cameras and sky in the main level · {key}")
            if full in used:
                raise ValueError(f"Duplicate entity {full} in {main}")
            used.add(full)
        if len(used) > 65536:
            raise ValueError(f"Too many entities in {main}")


def expand(data):
    tiles = entries(data.pop("tiles", []), True)
    margin = data.pop("margin", 0)
    if not number(margin, 0):
        raise ValueError("Expected a non-negative streaming margin")
    used = set()
    for region in data["regions"]:
        name = region.get("name")
        x, z, radius = check(region)
        members = list(entries(region.get("layers", [])))
        for tile in tiles:
            tx, _, tz = tile.get("pos", [0, 0, 0])
            edge = math.hypot(x-tx, z-tz) - radius - margin
            if edge <= tile.get("far_radius", tile["radius"]):
                layer = {k: tile[k] for k in ("name", "pos") if k in tile}
                layer["level"] = tile["level"] if edge <= tile["radius"] else tile["far"]
                members.append(layer)
                used.add(tile["name"])
                if len(members) > 64:
                    raise ValueError(f"More than 64 layers overlap {name}")
        if members:
            region["layers"] = entries(members)
    for tile in tiles:
        if tile["name"] not in used:
            raise ValueError(f'Tile {tile["name"]} is outside every region')
    return tiles
