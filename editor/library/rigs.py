"""Track glTF references in controls, motion databases and physical assemblies."""
import json
import subprocess
from pathlib import PurePosixPath
from .dependencies import read
from .document import local
from .recipes import unique

PHYSICS = ".physics.json"
MATCH = ".match.json"
EXT = (".rig.json", PHYSICS, MATCH)
LIMIT = 1 << 20


def valid_transfer(config):
    """Check options in the asset browser without opening the model or sampling channels."""
    if not isinstance(config, dict) or config.keys() - {"bones", "shapes", "ratio", "face"}:
        return False
    ratio, face = config.get("ratio", 1), config.get("face", True)
    if type(ratio) not in (float, int) or not 0 <= ratio <= 10000 or not isinstance(face, bool):
        return False
    if not face and "shapes" in config:
        return False
    for key in ("bones", "shapes"):
        mapping = config.get(key, {})
        if not isinstance(mapping, dict) or len(mapping) > 1024:
            return False
        for name, source in mapping.items():
            if not name or len(name.encode()) > 256 or not isinstance(source, str) or len(source.encode()) > 256:
                return False
    return True


def inspect(file):
    raw = read(file)
    if len(raw.encode()) > LIMIT:
        raise ValueError("骨骼资产超过 1 MiB")
    doc = json.loads(raw, object_pairs_hook=unique)
    if not isinstance(doc, dict) or type(doc.get("version")) is not int or doc["version"] != 1:
        raise ValueError("骨骼资产需要版本 1")
    if file.name.endswith(MATCH):
        for key, limit in (("clips", 128), ("bones", 12), ("samples", 6)):
            if not isinstance(doc.get(key), list) or not 1 <= len(doc[key]) <= limit:
                raise ValueError(f"动作匹配的 {key} 需要 1 到 {limit} 项")
        if not isinstance(doc.get("root"), str) or not doc["root"]:
            raise ValueError("请指定动作匹配的根骨骼")
        libraries = doc.get("libraries", [])
        if not isinstance(libraries, list) or len(libraries) > 15:
            raise ValueError("最多关联 15 个动作库")
        titles, sources = set(), set()
        for item in libraries:
            if not isinstance(item, dict) or item.keys() - {"transfer"} != {"name", "source"}:
                raise ValueError("关联动作库需要 name 和 source")
            if "transfer" in item and not valid_transfer(item["transfer"]):
                raise ValueError("跨模型动作库的位移、表情或骨骼映射无效")
            title, source = item["name"], item["source"]
            if (not isinstance(title, str) or title in ("", "*") or len(title.encode()) > 128 or
                    title in titles or not isinstance(source, str) or not source.endswith(MATCH) or
                    len(source.encode()) > 4095 or any(ord(c) < 32 for c in source) or
                    "\\" in source or ":" in source or PurePosixPath(source).is_absolute() or source in sources):
                raise ValueError("动作库名称或来源无效、重复")
            titles.add(title)
            sources.add(source)
        return doc
    if file.name.endswith(PHYSICS):
        if not isinstance(doc.get("bodies"), list) or not 1 <= len(doc["bodies"]) <= 128:
            raise ValueError("物理资产需要 1 到 128 个刚体")
        return doc
    if not isinstance(doc.get("controls"), list) or len(doc["controls"]) > 128:
        raise ValueError("骨骼控制需要版本 1 和不超过 128 个控制项")
    return doc


def targets(doc, name):
    if name.endswith(PHYSICS):
        items = [("physics", doc)] if "model" in doc else []
    elif name.endswith(MATCH):
        items = [("match", doc)]
        for library in doc.get("libraries", []):
            yield "library", library, library["source"]
    else:
        items = [("rig", doc), ("transfer", doc.get("transfer"))]
    for field, node in items:
        if field == "transfer" and field not in doc:
            continue
        value = node.get("model") if isinstance(node, dict) else None
        if (not isinstance(value, str) or not value.endswith((".glb", ".gltf")) or
                any(ord(c) < 32 for c in value) or "//" in value or len(value.encode()) > 4095):
            raise ValueError("无效的骨骼模型路径")
        yield field, node, value


def checked(assets, file, name):
    if not isinstance(name, str):
        raise ValueError("请指定资源的相对路径")
    depth = len(file.parent.relative_to(assets).parts)
    for part in name.split("/"):
        depth += -1 if part == ".." else 1
        if depth < 0 or part in ("", "."):
            raise ValueError("骨架模型路径超出 assets 或包含空目录")
    return local(assets, file.parent, name)


def index(graph, file):
    doc = inspect(file)
    linked = set()
    total = len(doc.get("clips", [])) if file.name.endswith(MATCH) else 0
    for key, ref, name in targets(doc, file.name):
        target = checked(graph.assets, file, name)
        graph.link(file, target, key)
        if key != "library":
            continue
        if target == file or target in linked:
            raise ValueError("不能重复引用动作库或引用自身")
        linked.add(target)
        if target.is_file() and not target.is_symlink():
            other = inspect(target)
            if other.get("libraries"):
                raise ValueError("请关联独立动作库")
            model = checked(graph.assets, file, doc.get("model"))
            same = model == checked(graph.assets, target, other.get("model"))
            if same and ("transfer" in ref or doc["root"] != other["root"]):
                raise ValueError("同一模型需要共用运动根节点，不能添加重定向")
            if not same and "transfer" not in ref:
                raise ValueError("跨模型动作库需要重定向配置")
            total += len(other["clips"])
            if total > 128:
                raise ValueError("合并后最多 128 个动作片段")


def rewrite(view, name):
    suffix = next(ext for ext in EXT if name.name.endswith(ext))
    if not view.after(name).name.endswith(suffix):
        raise ValueError(f"移动骨骼资产请保留 {suffix} 后缀")
    doc = inspect(view.root / name)
    changed = False
    for key, node, path in targets(doc, suffix):
        checked(view.root / "assets", view.root / name, path)
        after = view.relative(name, path)
        if after != path:
            changed = True
            node["source" if key == "library" else "model"] = after
    if changed:
        data = (json.dumps(doc, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()
        if len(data) > LIMIT:
            raise ValueError("移动后骨骼资产超过 1 MiB")
        view.write(view.after(name), data)


def validate(app, root, graph):
    """Run the full native pose check only for explicit strict asset audits."""
    disputed = {item["file"] for item in graph["issues"] if item["level"] == "error"}
    checks = {}
    for node in graph["nodes"]:
        path = node["id"]
        if path.startswith("assets/") and path.endswith(PHYSICS) and not node["missing"]:
            checks[path] = [app, "physics", root / path]
    for edge in graph["edges"]:
        name = edge["from"]
        if edge["field"] in ("rig", "match"):
            option = "--check-" + edge["field"]
            checks[name] = [app, "motion", root / edge["to"], option, root / name]
        elif edge["field"] == "physics" and name in checks:
            checks[name] += ["--check-model", root / edge["to"]]
    for name, args in checks.items():
        if name in disputed:
            continue
        try:
            test = subprocess.run(args, capture_output=True, text=True, errors="replace", timeout=90)
            if test.returncode == 0:
                continue
            message = (test.stderr or test.stdout).strip()[-480:] or "姿势检查失败"
        except (OSError, subprocess.TimeoutExpired) as error:
            message = str(error)
        graph["issues"].append(dict(file=name, level="error", line=1, detail=message))
