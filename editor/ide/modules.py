"""Local Bid imports. Only rewrite literal arguments in the root package."""
from bisect import bisect_right
import json
import os
from pathlib import Path
import re

from jobs import Busy
from .files import decode, digest, item, locate, read, stamp, tree

NAME = re.compile(r"[a-zA-Z_]\w*", re.ASCII)
# Bid comments do not nest. Keep quoted strings as single tokens, including
# unterminated ones in unfinished code. Never treat their contents as imports.
TOKEN = re.compile(r'''//[^\n]*|/\*[\s\S]*?(?:\*/|\Z)|"(?:[^"\\\r\n]|\\.)*"?|'(?:[^'\\\r\n]|\\.)*'?|\w+|\S''')


def package(root, relative):
    parts = Path(relative).parts
    return parts[0] == "bid_packages" or any(
        (root.joinpath(*parts[:i]) / "bid.mod").exists() for i in range(1, len(parts)))


def module(name):
    return name[:-4].replace("/", ".")


def imports(text):
    words = []
    for token in TOKEN.finditer(text):
        value = token[0]
        if value.startswith(("//", "/*")):
            continue
        if len(words) == 3 and value == ")":
            arg = words[2]
            if words[0][0] == "import" and words[1][0] == "(" and arg[0].startswith('"') and arg[0].endswith('"'):
                yield arg[0][1:-1], arg.start() + 1, arg.end() - 1
        words = [*words[-2:], token]


def users(root, source):
    if not all(NAME.fullmatch(part) for part in source[:-4].split("/")):
        return
    target = module(source)
    for row in tree(root):
        name = row["path"]
        if not name.endswith(".bid") or row["kind"] != "script" or package(root, name):
            continue
        raw = read(locate(root, name))
        if target.encode() not in raw:
            continue
        data = decode(raw)
        spans = [(a, b) for mod, a, b in imports(data["text"]) if mod == target]
        if spans:
            yield name, data, spans


def imported_by(root, source):
    if package(root, source):
        return []
    return [name for name, _, _ in users(root, source) if name != source]


def users_of_folder(root, folder):
    prefix = folder + "/"
    scripts = [r["path"] for r in tree(root) if r["kind"] == "script" and not package(root, r["path"])]
    targets = {module(p) for p in scripts if p.startswith(prefix)}
    if targets:
        for path in scripts:
            if path.startswith(prefix):
                continue
            text = decode(read(locate(root, path)))["text"]
            if any(mod in targets for mod, _, _ in imports(text)):
                yield path


def plan(root, source, destination):
    reserved = {"std", "bid_packages", "assets", "prefabs", "sources"}
    manifest = read(locate(root, "bid.mod")).decode("utf-8-sig")
    reserved.update(re.findall(r"^[ \t]*require\s+(\w+)\s+", manifest, re.M))
    for path in (source, destination):
        if not path.endswith(".bid") or package(root, path) or path.split("/")[0].removesuffix(".bid") in reserved:
            raise ValueError("仅支持重命名主工程中的本地 Bid 模块")
    if not all(NAME.fullmatch(part) for part in destination[:-4].split("/")):
        raise ValueError("Bid 模块的每段名称需使用字母、数字和下划线，不能以数字开头")
    edits, sites = [], []
    for name, data, spans in users(root, source):
        if name == source:
            raise ValueError("当前模块导入了自身，请先修复循环引用")
        text, parts, start = data["text"], [], 0
        breaks = [i for i, char in enumerate(text) if char == "\n"]
        for a, b in spans:
            sites.append({"path": name, "line": 1 + bisect_right(breaks, a)})
            parts.extend((text[start:a], module(destination)))
            start = b
        edits.append({"path": name, "revision": data["revision"], "text": "".join([*parts, text[start:]])})
    if len(edits) > 128:
        raise ValueError("引用文件超过单次事务的上限 128，请分批调整")
    return sites, edits


def rename(root, old, new, data, save, require):
    source, dest = data["path"], data["destination"]
    raw = read(old)
    if stamp(old) != data.get("stamp"):
        raise Busy("脚本已变更，请刷新工程")
    sites, edits = plan(root, source, dest)
    ids = [(e["path"], e["revision"]) for e in edits]
    revision = digest(json.dumps([source, dest, digest(raw), ids]).encode())
    result = {"revision": revision, "sites": sites, "files": len(ids)}
    if data.get("preview") is True:
        return result
    if data.get("revision") != revision:
        raise Busy("脚本或导入关系已改变，请重新预览")

    def move():
        require(old, raw, source)
        os.link(old, new)
        try:
            result = item(new, dest)
            old.unlink()
        except BaseException:
            if old.exists() and new.samefile(old):
                new.unlink()
            raise
        return result

    return save(root, edits, finish=move) if edits else move()
