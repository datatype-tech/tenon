"""A bounded in-memory timeline for one open editor document."""
from dataclasses import dataclass
import secrets
import time
import unicodedata

from jobs import Busy

CAPACITY = 512 << 10
LEASE = 60


def validate(text):
    """Keep the timeline in the same LF representation used by CodeMirror."""
    if (not isinstance(text, str) or "\0" in text or "\r\n" in text
            or len(text.encode()) > CAPACITY):
        raise ValueError("实时协作需要 512 KiB 以内的 UTF-8 文本")
    return text


def label(value, limit=24):
    if (not isinstance(value, str) or not 1 <= len(value.strip()) <= limit
            or any(unicodedata.category(c).startswith("C") for c in value)):
        raise ValueError("请输入有效的协作名称或定位信息")
    return value.strip()


def number(value):
    if type(value) is not int or not 0 <= value < 1 << 31:
        raise ValueError("协作版本或定位信息无效")
    return value


@dataclass
class Revision:
    text: str
    author: int
    name: str
    timestamp: int
    undo: int = 0


class Draft:
    """Keep the disk base separately so even a late joiner can share an unsaved edit."""

    def __init__(self, disk):
        self.disk = disk
        self.saved = self.version = self.counter = 0
        first = Revision(validate(disk["text"]), 0, "", 0)
        self.history = {0: first}
        self.size = len(first.text.encode())
        self.members = {}
        self.owner = 0

    @property
    def head(self):
        return self.history[self.version].text

    def prune(self, now):
        for key, user in list(self.members.items()):
            if now - user["seen"] >= LEASE:
                self.leave(key)

    def leave(self, key):
        if self.members.pop(key)["id"] == self.owner:
            self.owner = 0

    def join(self, data):
        name = label(data.get("name"))
        if self.disk["revision"] != data.get("revision"):
            raise Busy("磁盘版本已变更，请刷新后再加入")
        if len(self.members) >= 16:
            raise Busy("此文件已有 16 位参与者")
        if any(u["name"].casefold() == name.casefold() for u in self.members.values()):
            raise Busy("协作名称已被使用，请更换")
        self.counter += 1
        key = secrets.token_urlsafe(24)
        self.members[key] = {"id": self.counter, "name": name, "line": 1, "column": 1,
                             "entity": "", "seen": time.monotonic()}
        return {**self.snapshot(key, -1, data), "key": key, "fromDisk": self.saved}

    def member(self, key):
        if not isinstance(key, str) or key not in self.members:
            raise Busy("请重新加入实时协作，本地草稿已保留")
        return self.members[key]

    def require(self, user):
        if self.owner and self.owner != user["id"]:
            raise Busy("他人正在独占编辑，请等对方释放")

    def location(self, user, data):
        entity = data.get("entity", user["entity"])
        line = number(data.get("line", user["line"]))
        column = number(data.get("column", user["column"]))
        user.update(line=line, column=column, entity=label(entity, 240) if entity != "" else "",
                    seen=time.monotonic())

    def source(self, version):
        if version == self.saved:
            return self.disk["text"]
        if version not in self.history:
            raise Busy("修改基线已过期，请先保留本地草稿并重新加入")
        return self.history[version].text

    def append(self, user, text, undo=0):
        if self.head == text:
            return
        validate(text)
        self.version += 1
        self.history[self.version] = Revision(text, user["id"], user["name"],
                                              int(time.time() * 1000), undo)
        self.size += len(text.encode())
        while len(self.history) > 33 or self.size > 4 << 20:
            old = self.history.pop(next(iter(self.history)))
            self.size -= len(old.text.encode())

    def inverse(self, user, target):
        """Only invert a member's own still-retained event, once per event."""
        event = self.history.get(target)
        if (not event or event.author != user["id"] or target - 1 not in self.history
                or any(r.undo == target for r in self.history.values())):
            raise Busy("这次修改已撤回或超出保留范围")
        return event.text, self.history[target - 1].text

    def snapshot(self, key, base, request):
        user = self.member(key)
        users = [{k: v for k, v in item.items() if k != "seen"} for item in self.members.values()]
        reply = {"version": self.version, "saved": self.saved, "mine": user["id"],
                 "owner": self.owner, "users": users, "dirty": self.head != self.disk["text"]}
        if request.get("revision") != self.disk["revision"]:
            reply["disk"] = self.disk
        if base != self.version:
            reply["text"] = self.head
        if request.get("seen") != self.version:
            undone = {r.undo for r in self.history.values()}
            reply["events"] = [
                {"version": v, "name": r.name, "author": r.author, "time": r.timestamp,
                 "undo": r.undo, "available": v - 1 in self.history and v not in undone}
                for v, r in self.history.items() if v]
        return reply
