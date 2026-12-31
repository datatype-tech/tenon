"""Project-scoped collaboration requests for the desktop editor."""
from pathlib import Path
import os
import tempfile

from ide import history
from . import exchange, packet, review, storage, transaction


def receive(handler, project, size):
    if not 0 < size <= packet.WIRE_LIMIT:
        return handler.reply({"error": "请选择不超过 288 MiB 的协作包"}, status=413)
    inbox = storage.shelf(project.root, "inbox")
    with tempfile.NamedTemporaryFile(dir=inbox) as temp:
        while size:
            chunk = handler.rfile.read(min(256 << 10, size))
            if not chunk:
                raise ValueError("协作包上传中断")
            temp.write(chunk)
            size -= len(chunk)
        temp.flush()
        os.fsync(temp.fileno())
        bundle = packet.read(Path(temp.name))
        key = history.token()
        with project.lock:
            os.link(temp.name, inbox / key)
    return handler.reply({"id": key, "label": bundle.label, "count": len(bundle.rows)})


def respond(handler, project, data, modify):
    cmd = data.get("action")
    root, app, key = project.root, project.app, data.get("id")
    if cmd == "export":
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "Tenon.tnchange"
            with project.lock:
                if not data.get("version") or not data.get("files"):
                    raise ValueError("请先检查需要导出的文件")
                bundle = exchange.export(root, exchange.baseline(root, key), data.get("label"),
                                         data.get("files"), data["version"])
                bundle.write(path)
            return handler.transfer(path, False)
    if cmd in ("apply", "undo"):
        with modify(project):
            if cmd == "undo":
                result = transaction.undo(app, root, key)
            else:
                bundle = packet.read(storage.record(root, "inbox", key))
                result = transaction.apply(app, root, bundle, data.get("version"), data.get("choices"))
        return handler.reply(result)
    with project.lock:
        if cmd == "base":
            with storage.exclusive(root):
                result = exchange.create(root, data.get("label"))
        elif cmd == "status":
            result = exchange.status(root, exchange.baseline(root, key))
        elif cmd == "list":
            result = exchange.records(root)
        elif cmd == "review":
            bundle = packet.read(storage.record(root, "inbox", key))
            result, _ = review.inspect(app, root, bundle, data.get("choices"),
                                       data.get("version"), data.get("path"))
        elif cmd == "forget":
            with storage.exclusive(root):
                storage.record(root, data.get("role"), key).unlink()
                result = {"removed": key}
        else:
            raise ValueError("未知的协作操作")
    return handler.reply(result)
