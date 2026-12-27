"""Immutable bases and atomically replaced prefab heads for three-way updates."""
import hashlib
import json
import os
from contextlib import contextmanager
from pathlib import Path
import re
import tempfile

from .document import Document, FILES, identifier, indent, local, locations

LIMIT = 2 * 1024 * 1024


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def checked_item(file):
    if file.is_symlink() or not file.is_file() or file.stat().st_size > LIMIT:
        raise ValueError(f"无法读取预制体 {file.name}，文件缺失、过大或不是常规文件。")
    raw = file.read_bytes()
    data = json.loads(raw)
    if (not isinstance(data, dict) or data.get("schema") != 1 or not isinstance(data.get("origin"), str)
            or not isinstance(data.get("entity"), str)):
        raise ValueError("不支持的预制体格式。")
    return data, raw


def entity(app, text):
    doc = Document(app, Path("Prefab.tnm"), "level Prefab {\n" + text + "\n}")
    nodes = list(doc.nodes.values())[1:]
    if doc.links or not nodes or doc.content(nodes[0]["name"]) != text or any(
            item["parent"] == "Game" for item in nodes[1:]):
        raise ValueError("预制体必须有且仅有一个根实体，且不能包含其他实例。")
    return doc, nodes


def commit(path, raw, expected):
    temp = None
    try:
        with tempfile.NamedTemporaryFile(prefix=".tenon-", dir=path.parent, delete=False) as stream:
            temp = Path(stream.name)
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        if expected is None:
            os.link(temp, path)
        else:
            if checked_item(path)[1] != expected:
                raise ValueError("预制体已在其他窗口更新，请重新打开预制体库。")
            os.replace(temp, path)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


@contextmanager
def exclusive(folder):
    # Multiple editor processes can be working on levels in the same project.
    if os.name != "posix":
        yield
        return
    import fcntl
    fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


class Store:
    def __init__(self, app, level):
        self.app = app
        self.level = level
        self.root, self.assets = locations(level)

    def folder(self):
        return local(self.root, self.root, "prefabs")

    def path(self, key, version=""):
        if version and not re.fullmatch("[0-9a-f]{64}", version):
            raise ValueError("预制体版本无效。")
        head = identifier(key) + ".tnpf"
        path = ".history/" + version + ".tnpf" if version else head
        return local(self.root, self.folder(), path)

    def load(self, key, version=""):
        head, raw = checked_item(self.path(key))
        if version and digest(raw) != version:
            head, raw = checked_item(self.path(key, version))
            if digest(raw) != version:
                raise ValueError("历史版本校验失败。")
        return head, digest(raw)

    def publish(self, doc, changes):
        if not isinstance(changes, list) or len(changes) != 1 or not isinstance(changes[0], dict):
            raise ValueError("一次只能发布一个预制体。")
        request = changes[0]
        key = identifier(request.get("prefab"))
        name = request.get("entity")
        if name == "Game" or doc.owner(name) or doc.links.keys() & doc.subtree(name).keys():
            raise ValueError("请选取独立的实体树。已关联的实例需要先解除关联。")
        text = doc.content(name).replace("\r\n", "\n")
        prefix = indent(doc.text, doc.get(name)["start"])
        text = "\n".join(line.removeprefix(prefix) for line in text.split("\n"))
        origin = self.level.relative_to(self.assets).as_posix()
        local(self.assets, self.assets, origin)
        data = {"schema": 1, "entity": text, "origin": origin}
        raw = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()
        if len(raw) > LIMIT:
            raise ValueError("预制体不能超过 2 MiB。")
        _, nodes = entity(self.app, text)
        for node in nodes:
            for field in FILES & node["values"].keys():
                value = node["values"][field]
                if value and not (isinstance(value, str) and value.startswith("builtin:")):
                    local(self.assets, self.level.parent, value)
        head = self.path(key)
        head.parent.mkdir(exist_ok=True)
        with exclusive(head.parent):
            self.replace_head(head, key, request, raw)

    def replace_head(self, head, key, request, raw):
        previous = checked_item(head)[1] if head.exists() else None
        if (digest(previous) if previous else "") != request.get("version", ""):
            raise ValueError("库中已存在同名预制体或版本已改变。请刷新后确认更新。")
        if previous == raw:
            return
        if previous:
            archive = self.path(key, digest(previous))
            archive.parent.mkdir(exist_ok=True)
            if not archive.exists():
                commit(archive, previous, None)
            if checked_item(archive)[1] != previous:
                raise ValueError("历史版本校验失败。")
        commit(head, raw, previous)
