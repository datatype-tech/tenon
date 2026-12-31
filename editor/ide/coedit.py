"""Live editor sessions use the project lock for transitions and release it for parsing."""
from contextlib import contextmanager
from time import monotonic

from jobs import Busy
from project import files as list_files
from team.decide import Choice
from . import files, writes
from .shared_draft import Draft, number, validate


@contextmanager
def modify(project):
    with project.lock, project.jobs.lock:
        if project.jobs.running:
            raise Busy("构建正在读取工程，请等任务结束再更改磁盘文件")
        yield
        project.levels = list_files(project.root / "assets", ".tnm")
        project.tapes[:] = list_files(project.root / "takes", ".tnr")


def sessions(project):
    if not hasattr(project, "coedit"):
        project.coedit = {}
    for path, draft in list(project.coedit.items()):
        draft.prune(monotonic())
        if not draft.members:
            del project.coedit[path]
    return project.coedit


def lookup(project, name, join=False):
    """A replacement on disk ends the session before anyone can save over it."""
    rooms = sessions(project)
    if not isinstance(name, str):
        raise ValueError("需要工程相对路径")
    draft = rooms.get(name)
    if not draft and not join:
        raise Busy("实时协作已结束，本地草稿已保留")
    try:
        path = files.locate(project.root, name)
        stamp = files.stamp(path)
        if draft and stamp != draft.disk["stamp"]:
            if files.digest(files.read(path)) != draft.disk["revision"]:
                raise Busy("文件已在协作外修改，本地草稿已保留")
            draft.disk["stamp"] = stamp
    except (OSError, ValueError):
        rooms.pop(name, None)
        raise
    if draft:
        return draft
    if len(rooms) >= 8:
        raise Busy("已同时协作 8 个文件，请先退出其他文件")
    draft = Draft(files.document(project.root, name))
    rooms[name] = draft
    return draft


def save(project, changes):
    """Validate every shared version before the editor stages the first disk write."""
    rooms = sessions(project)
    accepted = {}
    if not isinstance(changes, list) or not 1 <= len(changes) <= 128:
        raise ValueError("请一次保存 1 至 128 个文件")
    for item in changes:
        if not isinstance(item, dict) or not isinstance(name := item.get("path"), str):
            raise ValueError("需要文档和版本号")
        if name not in rooms and "session" not in item:
            continue
        draft = lookup(project, name)
        member = draft.member(item.get("session"))
        draft.require(member)
        if (number(item.get("version")) != draft.version or draft.head != item.get("text")
                or item.get("revision") != draft.disk["revision"]):
            raise Busy("共享草稿已变化，请同步后保存")
        accepted[name] = draft
    result = writes.save(project.root, changes)
    for item in result:
        if draft := accepted.get(item["path"]):
            draft.disk = {**draft.disk, **item, "text": draft.head}
            draft.saved = draft.version
    return result


def combine(app, name, before, offered, current, choices):
    if offered == current or before == offered:
        return current, []
    if current == before:
        return offered, []
    if not isinstance(choices, dict):
        raise ValueError("请逐项解决协作冲突")
    merge = Choice(choices)
    _, output = merge.combine(app, name, before.encode(), offered.encode(), current.encode())
    pending = any(not conflict["choice"] for conflict in merge.conflicts)
    if pending:
        return None, merge.conflicts
    return validate(output.decode()), []


def request(project, data):
    op, name, key = (data.get(field) for field in ("op", "path", "key"))
    with project.lock:
        draft = lookup(project, name, op == "join")
        if op == "join":
            return draft.join(data)
        user = draft.member(key)
        if op == "leave":
            draft.leave(key)
            sessions(project)
            return {"left": True}
        draft.location(user, data)
        base = number(data.get("base"))
        if op in ("lock", "unlock"):
            draft.require(user)
            draft.owner = user["id"] if op == "lock" else 0
            return draft.snapshot(key, base, data)
        if op not in ("pulse", "undo"):
            raise ValueError("未知的协作操作")
        blocked = bool(draft.owner and draft.owner != user["id"])
        if op == "pulse" and ("text" not in data or blocked):
            return draft.snapshot(key, base, data)
        draft.require(user)
        current, version = draft.head, draft.version
        if op == "undo":
            if version != base:
                raise Busy("共享草稿已变化，请同步后撤回")
            target = number(data.get("target"))
            before, offered = draft.inverse(user, target)
        else:
            before, offered = draft.source(base), validate(data.get("text"))
            if base == version or offered == current:
                draft.append(user, offered)
                return {**draft.snapshot(key, draft.version, data), "ack": True}
            reply = draft.snapshot(key, base, data)
    choices = data.get("choices", {}) if op == "pulse" and version == data.get("against") else {}
    result, conflicts = combine(project.app, name, before, offered, current, choices)
    if op == "pulse":
        # The client may have typed while parsing. Let it accept and submit a rebased draft.
        return {**reply, "candidate": result, "conflicts": conflicts}
    with project.lock:
        if lookup(project, name) is not draft or draft.version != version:
            raise Busy("其他参与者正在修改，请同步后撤回")
        draft.require(draft.member(key))
        if conflicts:
            raise Busy("后续修改与此次撤回冲突，已保留共享版本")
        draft.append(user, result, target)
        return draft.snapshot(key, base, data)
