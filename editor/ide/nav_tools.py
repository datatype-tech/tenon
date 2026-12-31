"""Run the project's Bid navigation tool on an unsaved document snapshot."""
import json
import math
from pathlib import Path
import re
import tempfile

from workspace import engine
from .files import encode


def document(obj, limit):
    text = json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf8")
    if len(text) > limit:
        raise ValueError("导航文档过大")
    return text


def bake(app, folder, mesh, params):
    name = params["bake"]
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z_]\w{0,200}\.tnm", name, flags=re.ASCII):
        raise ValueError("关卡文件名应与 level 名称一致")
    floor = params.get("floor")
    if (not isinstance(floor, str) or len(floor) > 16384 or
            not re.fullmatch(r"[A-Za-z_]\w*(?:,[A-Za-z_]\w*){0,63}", floor, flags=re.ASCII)):
        raise ValueError("请选择地面实体")
    space = params.get("space", "xyz")
    if space not in ("xz", "xyz"):
        raise ValueError("请选择导航平面或三维坐标")
    source = folder / name
    source.write_bytes(encode(mesh))
    target = folder / "surface.tnav"
    terrain = params.get("terrain", "")
    if not isinstance(terrain, str) or len(terrain.encode("utf8")) > 1 << 20:
        raise ValueError("地形草稿不得超过 1 MiB")
    draft = folder / "input.terrain.json"
    draft.write_text(terrain, encoding="utf8")
    args = ["--terrain-source", draft]
    for option in ("cell", "radius", "height", "slope"):
        if option not in params:
            continue
        n = params[option]
        if type(n) not in (int, float) or not -1e9 <= n <= 1e9 or not math.isfinite(n):
            raise ValueError("无效的尺寸")
        args.extend(("--" + option, str(n)))
    engine(app, "navmesh", source, "--floor", floor, "--space", space, *args, "-o", target)
    return json.loads(target.read_bytes())


def solve(project, data):
    params, mesh = data.get("query"), data.get("mesh")
    if not isinstance(params, dict):
        raise ValueError("需要导航查询")
    with tempfile.TemporaryDirectory(prefix="tenon-nav-") as tmp:
        folder = Path(tmp)
        if "bake" in params:
            return bake(project.app, folder, mesh, params)
        terrain = "heightfield" in params
        source = folder / ("surface.terrain.json" if terrain else "surface.tnav")
        request = folder / "query.json"
        source.write_bytes(document(mesh, (1 if terrain else 16) << 20))
        request.write_bytes(document(params, 1 << 20))
        return json.loads(engine(project.app, "navmesh", source, "--query", request))
