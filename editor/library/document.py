"""A read-only view of the Bid parser's source ranges. Offsets are code points."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

# These fields reference declarations, so both bare and quoted names follow renames.
MATERIALS = {"material", "albedo_source", "metal_rough_source", "emissive_source",
             "normal_source", "occlusion_source"}
FILES = {"src", "material_file", "albedo_map", "metal_rough_map", "emissive_map", "normal_map",
         "occlusion_map", "opacity_map", "environment", "irradiance"}
NAME = r"[A-Za-z_][A-Za-z0-9_]{0,95}"
MARK = re.compile(r"^[ \t]*# @tenon-prefab (" + NAME + r") ([0-9a-f]{64})[ \t]*\r?\n", re.M)


def identifier(value):
    if not isinstance(value, str) or not re.fullmatch(NAME, value):
        raise ValueError("名称应为 1–96 位字母、数字或下划线，首位不能是数字。")
    return value


def locations(level):
    for parent in level.parents:
        if parent.name == "assets" and (parent.parent / "bid.mod").is_file():
            if parent.is_symlink():
                raise ValueError("资源目录不能是符号链接。")
            return parent.parent, parent
    return level.parent, level.parent


def local(root, base, value):
    if not isinstance(value, str) or not value or ":" in value or "\\" in value or value.startswith("/"):
        raise ValueError(f"无效的相对路径 {value!r}")
    target = Path(os.path.normpath(base / value))
    if root not in target.parents:
        raise ValueError(f"资源路径越界 {value!r}")
    for part in (target, *target.parents):
        if part == root:
            break
        if part.is_symlink():
            raise ValueError(f"资源路径包含符号链接 {value!r}")
    return target


def splice(source, edits):
    chunks, cursor = [], 0
    for start, end, new in sorted(edits):
        if not cursor <= start <= end <= len(source):
            raise ValueError("重叠或无效的源码范围。")
        chunks.extend((source[cursor:start], new))
        cursor = end
    return "".join(chunks) + source[cursor:]


def indent(text, at):
    spaces = text[text.rfind("\n", 0, at)+1:at]
    return spaces if not spaces.strip() else re.match(r"[ \t]*", spaces)[0]


class Document:
    def __init__(self, app, filename, text):
        self.text = text
        self.eol = "\r\n" if "\r\n" in text else "\n"
        with tempfile.TemporaryDirectory(prefix="tenon-outline-") as folder:
            draft = Path(folder) / filename.name
            draft.write_bytes(text.encode())
            proc = subprocess.run([app, "edit", draft, "--outline"], capture_output=True, timeout=60)
            if proc.returncode:
                reason = (proc.stderr or proc.stdout).decode(errors="replace").replace(str(draft), filename.name)
                raise ValueError(reason.strip()[-600:])
            self.nodes = {n["name"]: n for n in json.loads(proc.stdout)}
        self.links = {}
        stack = []
        by_start = iter(self.nodes.values())
        node = next(by_start, None)
        for marker in MARK.finditer(text):
            while node and node["start"] <= marker.start():
                while stack and stack[-1]["end"] < node["start"]:
                    stack.pop()
                stack.append(node)
                node = next(by_start, None)
            while stack and stack[-1]["end"] < marker.end():
                stack.pop()
            if (len(stack) < 2 or stack[-1]["name"] in self.links or
                    marker.start() < stack[-1]["body"] or
                    any(p["name"] in self.links for p in stack[:-1])):
                raise ValueError("预制体标记重复、嵌套或位置无效。")
            self.links[stack[-1]["name"]] = marker

    def get(self, name):
        if not isinstance(name, str) or name not in self.nodes:
            raise ValueError("找不到指定的实体。")
        return self.nodes[name]

    def subtree(self, name):
        top = self.get(name)
        return {k: n for k, n in self.nodes.items() if top["start"] <= n["start"] < top["end"]}

    def content(self, name):
        node = self.get(name)
        return self.text[node["start"]:node["end"]]

    def owner(self, name):
        self.get(name)
        while name:
            if name in self.links:
                return name
            name = self.get(name)["parent"]
        return None
