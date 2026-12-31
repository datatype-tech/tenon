"""Track every terrain model, even when a layer currently has zero instances."""
import json

from .dependencies import read
from .recipes import unique
from .rigs import checked

EXT = ".terrain.json"
LIMIT = 1 << 20


def inspect(file):
    raw = read(file)
    if len(raw.encode()) > LIMIT:
        raise ValueError("地形资产超过 1 MiB")
    doc = json.loads(raw, object_pairs_hook=unique)
    if (not isinstance(doc, dict) or type(doc.get("version")) not in (int, float) or doc["version"] != 1
            or not isinstance(doc.get("scatter", []), list) or len(doc.get("scatter", [])) > 16):
        raise ValueError("地形资产需要版本 1 和不超过 16 个散布层")
    return doc


def targets(doc):
    for item in doc.get("scatter", []):
        if not isinstance(item, dict):
            raise ValueError("无效的散布层")
        name = item.get("src", "")
        if item.get("style") != "model":
            if name != "":
                raise ValueError("只有模型散布层可以设置 src")
            continue
        if (not isinstance(name, str) or not name.endswith((".glb", ".gltf")) or
                any(ord(c) < 32 for c in name) or len(name.encode()) > 1024):
            raise ValueError("无效的散布模型路径")
        yield item, name


def index(graph, file):
    for item, name in targets(inspect(file)):
        graph.link(file, checked(graph.assets, file, name), "scatter", name=str(item.get("name", "")))


def rewrite(view, name):
    if not view.after(name).name.endswith(EXT):
        raise ValueError(f"移动地形资产请保留 {EXT} 后缀")
    doc = inspect(view.root / name)
    changed = False
    for item, path in targets(doc):
        checked(view.root / "assets", view.root / name, path)
        after = view.relative(name, path)
        if len(after.encode()) > 1024:
            raise ValueError("散布模型路径超过 1024 字节")
        if after != path:
            changed = True
            item["src"] = after
    if changed:
        data = (json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode()
        if len(data) > LIMIT:
            raise ValueError("移动后的地形资产超过 1 MiB")
        view.write(view.after(name), data)
