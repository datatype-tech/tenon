"""Resolve one changed path without touching the working tree."""
from pathlib import Path
import subprocess

from ide import files
from . import lines, markup, objects, packet


def text(data):
    if data is None or b"\0" in data or len(data) > files.TEXT_LIMIT:
        return None
    try:
        return files.decode(data)["text"]
    except UnicodeError:
        return None


def excerpt(value, limit=2048):
    if value is None or len(value) <= limit:
        return value
    return value[:limit] + "\n…"


class Choice:
    """Each conflict receives an index in the deterministic parse of this exact review."""
    def __init__(self, decision):
        if not isinstance(decision, dict) and decision not in ("auto", "local", "incoming"):
            raise ValueError("合并选择无效")
        self.mode = "parts" if isinstance(decision, dict) else decision
        if self.mode == "parts" and not all(v in ("local", "incoming") for v in decision.values()):
            raise ValueError("合并选择无效")
        self.choices = decision if self.mode == "parts" else {}
        self.conflicts = []
        self.reason = ""

    def choose(self, label, before, local, incoming):
        if len(self.conflicts) >= 512:
            raise ValueError("重叠修改超过 512 处，请整份选择文件")
        index = str(len(self.conflicts))
        decision = self.choices.get(index)
        if index in self.choices and decision not in ("local", "incoming"):
            raise ValueError("冲突选择无效")
        self.conflicts.append({"id": index, "field": excerpt(label, 256),
                               "base": excerpt(before), "local": excerpt(local),
                               "incoming": excerpt(incoming), "choice": decision})
        return incoming if decision == "incoming" else local

    def combine(self, app, name, base, local, incoming):
        if self.mode in ("local", "incoming"):
            return self.mode, local if self.mode == "local" else incoming
        path = Path(name)
        if files.kind(path) in files.TEXT and all(s is not None for s in (base, local, incoming)):
            strings = tuple(map(text, (base, local, incoming)))
            if None not in strings:
                try:
                    if path.suffix == ".tnm":
                        method = "fields"
                        result = markup.merge(app, name, *strings, self.choose)
                    elif files.kind(path) == "json":
                        method = "json"
                        result = objects.merge(*strings, self.choose)
                    else:
                        method = "lines"
                        result = lines.merge(*strings, self.choose)
                    return method, files.encode(result, local)
                except (ValueError, RecursionError, subprocess.SubprocessError) as error:
                    self.reason = excerpt(str(error), 240)
                    self.conflicts.clear()
        self.reason = self.reason or "同一资源被替换，或一侧已添加或删除文件"
        self.choose("整个文件", *map(packet.identity, (base, local, incoming)))
        return "file", incoming if self.choices.get("0") == "incoming" else local

    def resolve(self, app, name, old, base, local, incoming):
        current, new = map(packet.identity, (local, incoming))
        if current == new:
            method, result = "same", local
        elif self.mode == "local":
            method, result = "local", local
        elif current == old:
            method, result = "direct", incoming
        else:
            method, result = self.combine(app, name, base, local, incoming)
        if self.choices.keys() - {c["id"] for c in self.conflicts}:
            raise ValueError("冲突位置已改变，请重新检查")
        if method == "file" and self.mode == "parts":
            raise ValueError("文件结构已改变，请整份选择")
        pending = sum(c["choice"] is None for c in self.conflicts)
        action = ("conflict" if pending else "same" if current == new else "keep" if result == local
                  else "add" if local is None else "delete" if result is None
                  else "merge" if method in {"fields", "json", "lines"} else "edit")
        return result, {"path": name, "action": action, "method": method, "old": old, "current": current,
                        "new": new, "size": len(result or b""), "conflicts": len(self.conflicts),
                        "pending": pending, "reason": self.reason}
