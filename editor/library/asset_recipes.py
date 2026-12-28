"""Transfer only the import rules needed to reproduce the selected game assets."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from .recipes import MANIFEST, RECEIPT, Plan, load, records, signature
from .reimport import build


def closure(plan, assets):
    """Follow generated inputs upstream, including glTF companions."""
    needed, used = set(assets), set()
    todo = list(assets)
    while todo:
        name = todo.pop()
        if name in used or name not in plan.rows:
            continue
        used.add(name)
        for src in plan.rows[name]["inputs"]:
            if not plan.hashes[src]:
                raise ValueError("打包缺少源文件 " + src)
            if src not in needed:
                todo.append(src)
                needed.add(src)
    return needed, used


def include(root, files, spec):
    if not (root / MANIFEST).exists():
        return
    plan = Plan(root)
    needed, used = closure(plan, files)
    if not used:
        return
    for name in sorted(used):
        if plan.rows[name]["status"] != "ready":
            raise ValueError("请先更新导入产物 " + name)
    rules = load(root / MANIFEST, "rules")
    spec["rules"] = sorted((r for r in rules if r["output"] in used), key=lambda r: r["output"])
    files.update(needed)


def save(path, field, values):
    data = {"schema": 1, field: values}
    content = json.dumps(data, sort_keys=True, ensure_ascii=False, indent=2, allow_nan=False)+"\n"
    # Files in the project draft share inodes with their originals.
    path.unlink(missing_ok=True)
    path.write_text(content, encoding="utf-8")


def reproduce(app, source, data, files, verify):
    """Do not import a foreign lock file or trust an output just because it was hashed."""
    save(source / MANIFEST, "rules", data["rules"])
    plan = Plan(source)
    needed, used = closure(plan, files)
    if not used or set(plan.rows) != used or needed != set(data["files"]):
        raise ValueError("源文件或导入规则与入口依赖不一致。")
    files.update(needed)
    if not verify:
        return
    outputs = {}
    with TemporaryDirectory(dir=source.parent) as tmp:
        for name, row in plan.rows.items():
            # Rebuild with the local allowlisted tools, never commands from the archive.
            dst = Path(tmp) / name
            actual = build(app, source / row["source"], dst, row)
            if actual != data["files"][name]["sha256"]:
                raise ValueError(f"本机重建结果与包内产物不同 {name}，请检查 SDK 和原始资源。")
            outputs[name] = dict(sha256=actual, fingerprint=signature(row, plan.hashes))
            dst.unlink()
    save(source / RECEIPT, "outputs", outputs)


def merge(root, draft, source, data, update):
    incoming = Plan(source)
    old = Plan(root) if (root / MANIFEST).exists() else None
    present = load(root / MANIFEST, "rules") if old else []
    original = records(root)
    current = original.copy()
    added = []
    for spec in data["rules"]:
        name = spec["output"]
        row = incoming.rows[name]
        prior = old.rows.get(name) if old else None
        if prior:
            if any(row[k] != prior[k] for k in ("tool", "source", "args", "inputs")):
                raise ValueError("目标使用了不同的导入规则 " + name)
        else:
            if (root / name).exists():
                raise ValueError("不能将目标中的普通资源改为自动生成文件 " + name)
            added.append(spec)
        current[name] = incoming.previous[name]
    if added:
        save(draft / MANIFEST, "rules", present + added)
        update.append(MANIFEST)
    if original != current:
        save(draft / RECEIPT, "outputs", current)
        update.append(RECEIPT)
    combined = Plan(draft)
    for name in incoming.rows:
        if combined.rows[name]["status"] != "ready":
            raise ValueError("合并后无法复现产物 " + name)
    if old:
        for name, row in old.rows.items():
            merged = combined.rows[name]
            if row["inputs"] != merged["inputs"] or (
                    name not in incoming.rows and row["status"] != merged["status"]):
                raise ValueError("导入会改变目标现有规则的依赖 " + name)
