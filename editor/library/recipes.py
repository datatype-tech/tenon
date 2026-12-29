"""A bounded asset build graph. Projects choose data and tools, never commands."""
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import re

from .dependencies import gltf, read
from .document import local

MANIFEST, RECEIPT = "tenon.imports", "tenon.imports.lock"
TOOLS = {
    "mipmap": ((".png", ".jpg", ".jpeg"), ".tvt", "space", ("srgb", "linear")),
    "meshpack": ((".glb",), ".glb", "extension", ("khr", "ext")),
    "cluster": ((".glb", ".gltf"), ".tvg", "part", ()),
    "navmesh": ((".glb", ".gltf", ".tnm"), ".tnav", "part", ()),
}
LABELS = {"ready":"已是最新", "changed":"源文件或导入选项已变", "waiting":"上游产物需更新",
          "missing":"尚未生成", "unknown":"缺少生成记录", "edited":"产物已被外部修改",
          "blocked":"缺少源文件"}
SDK = (Path(__file__).resolve().parents[2] / "bid.mod").read_text("utf-8").strip()


def checksum(path):
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise ValueError(f"需要常规文件 {path}")
    if not path.exists():
        return None
    h = sha256()
    with path.open("rb") as f:
        for buf in iter(lambda: f.read(1 << 20), b""):
            h.update(buf)
    return h.hexdigest()


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"字段重复 {key}")
        result[key] = value
    return result


def load(path, key):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"需要常规文件 {path.name}")
    data = json.loads(read(path), object_pairs_hook=unique)
    if not isinstance(data, dict) or set(data) != {"schema", key} or type(data["schema"]) is not int or data["schema"] != 1:
        raise ValueError(f"{path.name} 格式错误")
    return data[key]


def file(root, path, dest=False):
    if not isinstance(path, str) or not path.isprintable() or not path:
        raise ValueError("需要项目相对路径")
    item = PurePosixPath(path)
    folder = ("assets",) if dest else ("assets", "sources")
    if (len(item.parts) < 2 or item.parts[0] not in folder or path != item.as_posix()
            or any(p.startswith(".") or p[-1] in " .:" for p in item.parts)):
        raise ValueError(f"无效的导入路径 {path}")
    return local(root, root, path)


def parse(root, spec):
    if not isinstance(spec, dict) or not isinstance(spec.get("tool"), str) or spec["tool"] not in TOOLS:
        raise ValueError("未知的导入工具")
    tool, src, out = spec["tool"], spec.get("source"), spec.get("output")
    types, suffix, field, choices = TOOLS[tool]
    allowed = {"tool", "source", "output", field}
    bake = tool == "navmesh" and isinstance(src, str) and src.endswith(".tnm")
    if bake:
        allowed = {"tool", "source", "output", "floor", "height", "radius", "cell"}
    if tool == "navmesh":
        allowed.add("space")
    if tool == "mipmap":
        allowed.add("tiles")
    if set(spec) - allowed:
        raise ValueError(f"{tool} 不支持额外参数")
    if file(root, src).suffix not in types or file(root, out, True).suffix != suffix:
        raise ValueError(f"{tool} 需要 {types} → {suffix}")
    args = []
    if field in spec or choices:
        val = spec.get(field, choices[0] if choices else None)
        if val not in choices and (choices or type(val) is not int or not 0 <= val < (1 << 31)):
            raise ValueError(f"{tool} 的 {field} 参数无效")
        args = ["--"+field, str(val)]
    if tool == "mipmap" and "tiles" in spec:
        if type(spec["tiles"]) is not bool:
            raise ValueError("mipmap 的 tiles 应为布尔值")
        if spec["tiles"]:
            args.append("--tiles")
    if bake:
        floor = spec.get("floor")
        if not isinstance(floor, str) or not re.fullmatch(r"[a-zA-Z_]\w*", floor, flags=re.ASCII):
            raise ValueError("场景导航需要 floor 地面实体")
        args.extend(("--floor", floor))
        for key, minimum in (("cell", 0.01), ("radius", 0), ("height", 0)):
            if key not in spec:
                continue
            value = spec[key]
            if type(value) not in (int, float) or not minimum <= value <= 1000 or (key == "height" and value == 0):
                raise ValueError("无效的导航尺寸 " + key)
            args.extend(("--" + key, str(value)))
    if tool == "navmesh" and "space" in spec:
        if spec["space"] not in ("xz", "xyz"):
            raise ValueError("navmesh 的 space 应为 xz 或 xyz")
        args.extend(["--space", spec["space"]])
    return {"tool":tool, "source":src, "output":out, "args":args, "inputs":[src]}


def ordered(rules):
    # An output can be a later rule's source. No dependence on JSON order.
    done = {}
    for target in rules:
        path = {}
        name = target
        while name in rules and name not in done:
            if name in path:
                raise ValueError("导入循环 " + " → ".join([*path, name]))
            path[name] = rules[name]
            name = rules[name]["source"]
        done.update(reversed(path.items()))
    return done


def records(root):
    path = root / RECEIPT
    rows = load(path, "outputs") if path.exists() or path.is_symlink() else {}
    if not isinstance(rows, dict):
        raise ValueError(f"无效的生成记录 {RECEIPT}")
    for key, row in rows.items():
        file(root, key, True)
        if (not isinstance(row, dict) or set(row) != {"fingerprint", "sha256"} or
                not all(isinstance(v, str) and re.fullmatch("[0-9a-f]{64}", v) for v in row.values())):
            raise ValueError(f"无效的生成记录 {key}")
    return rows


def signature(row, hashes):
    inputs = [(path, hashes[path]) for path in row["inputs"]]
    spec = [SDK, 1, row["tool"], row["args"], inputs]
    return sha256(json.dumps(spec, separators=(",", ":")).encode()).hexdigest()


class Plan:
    def __init__(self, root):
        self.root = root
        self.hashes = {name:checksum(root / name) for name in (MANIFEST, RECEIPT)}
        items = load(root / MANIFEST, "rules")
        if not isinstance(items, list) or len(items) > 1024:
            raise ValueError("rules 必须是最多 1024 项的数组")
        self.previous = records(root)
        rules, seen = {}, set()
        for spec in items:
            r = parse(root, spec)
            name = r["output"]
            if name.casefold() in seen:
                raise ValueError("重复的产物路径 " + name)
            seen.add(name.casefold())
            rules[name] = r
        self.rows = ordered(rules)
        for name, row in self.rows.items():
            src = row["source"]
            path = root / src
            if src not in self.hashes:
                self.hashes[src] = checksum(path)
            if src not in rules and path.suffix in (".gltf", ".glb") and path.is_file():
                deps = set()
                group = root / src.split("/", 1)[0]
                for _, uri in gltf(path):
                    dep = local(group, path.parent, uri).relative_to(root).as_posix()
                    file(root, dep)
                    if dep in rules:
                        raise ValueError(f"glTF 外部资源需为源文件 {dep}")
                    deps.add(dep)
                row["inputs"].extend(sorted(deps))
            for item in [*row["inputs"], name]:
                if item not in self.hashes:
                    self.hashes[item] = checksum(root / item)
            row["status"] = self.status(row)

    def status(self, row):
        src, name = row["source"], row["output"]
        actual, previous = self.hashes[name], self.previous.get(name)
        if actual and previous and actual != previous["sha256"]:
            return "edited"
        if any(p not in self.rows and not self.hashes[p] for p in row["inputs"]):
            return "blocked"
        if src in self.rows and self.rows[src]["status"] != "ready":
            return "waiting"
        if not actual:
            return "missing"
        if not previous:
            return "unknown"
        return "ready" if previous["fingerprint"] == signature(row, self.hashes) else "changed"
