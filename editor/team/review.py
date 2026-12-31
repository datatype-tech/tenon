"""Bind every approval to both the archive identity and the bytes currently on disk."""
import base64
from collections import Counter
from pathlib import Path

from ide import files
from jobs import Busy
from . import decide, packet, storage

DETAIL = 160000


def preview(name, states, choice):
    values = {}
    if files.kind(Path(name)) in files.TEXT:
        for k, data in states.items():
            value = decide.text(data)
            if value is not None:
                values[k] = decide.excerpt(value, DETAIL)
    previews = {}
    types = {".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg", ".webp": "webp"}
    mime = types.get(Path(name).suffix.lower())
    if mime:
        for key in ("local", "incoming"):
            data = states[key]
            if data and len(data) <= files.TEXT_LIMIT:
                previews[key] = "data:image/" + mime + ";base64," + base64.b64encode(data).decode("ascii")
    return {"texts": values, "previews": previews,
            "sizes": {k: len(v) if v is not None else None for k, v in states.items()},
            "parts": choice.conflicts, "limit": DETAIL}


def inspect(app, root, bundle, choices=None, expected=None, detail=None, undo=False):
    """Return a serializable plan and a map of approved before/after pairs."""
    if choices is None:
        choices = {}
    if not isinstance(choices, dict) or choices.keys() - bundle.rows.keys():
        raise ValueError("包含不属于本次审阅的选择")
    if detail is not None and (not isinstance(detail, str) or detail not in bundle.rows):
        raise ValueError("协作包没有这项文件")
    known = {}
    paths = {n: storage.locate(root, n, known) for n in sorted(bundle.rows)}
    current = {name: storage.revision(path) for name, path in paths.items()}
    version = files.digest(packet.encode([bundle.index(), current]))
    if expected is not None and expected != version:
        raise Busy("审阅后文件有变化，请重新审阅")
    doc = {"label": bundle.label, "version": version, "files": [], "choices": choices}
    total, changes = 0, {}
    for name, path in paths.items():
        if detail is not None and detail != name:
            continue
        old, new = bundle.rows[name]
        if undo and current[name] not in (old, new):
            raise Busy(f"合并后文件已有改动，不能直接撤销 · {name}")
        local = storage.load(path, current[name])
        total += len(local or b"")
        if total > storage.MAX_BUNDLE:
            raise ValueError("本机待检查文件超过 256 MiB，请拆分协作包")
        base, incoming = bundle.payload.get(old), bundle.payload.get(new)
        choice = decide.Choice(choices.get(name, "auto"))
        result, item = choice.resolve(app, name, old, base, local, incoming)
        doc["files"].append(item)
        if detail:
            states = {"base": base, "local": local, "incoming": incoming, "result": result}
            doc["detail"] = preview(name, states, choice)
        if local != result and not item["pending"]:
            changes[name] = local, result
    doc["counts"] = dict(Counter(i["action"] for i in doc["files"]))
    doc["pending"] = sum(i["pending"] for i in doc["files"])
    return doc, changes
