"""Exchange project assets from Studio without accepting paths outside the open project."""
from contextlib import contextmanager
from pathlib import Path
import re
import tempfile

from jobs import Busy
from library import asset_packs, asset_zip, graph
from project import files


def items(project):
    names = []
    for group in ("prefabs", "assets"):
        for file in graph.files(project.root / group):
            name = file.relative_to(project.root).as_posix()
            try:
                asset_zip.asset(name, root=True)
            except ValueError:
                continue
            names.append(name)
    return names


@contextmanager
def idle(project):
    with project.lock, project.jobs.lock:
        if project.jobs.running:
            raise Busy("请等当前任务完成后再使用资源包。")
        yield


def download(handler, project, data):
    with tempfile.TemporaryDirectory(prefix="tenon-pack-") as tmp:
        archive = Path(tmp) / "Tenon-Assets.zip"
        with idle(project):
            asset_packs.export(project.app, project.root, data.get("roots"), archive, data.get("sources", False))
        handler.transfer(archive, False)


def upload(handler, project, length):
    preview = handler.path == "/packs/preview"
    revision = None if preview else handler.headers.get("X-Tenon-Revision", "")
    if not preview and not re.fullmatch("[0-9a-f]{64}", revision):
        raise ValueError("请先预览此资源包。")
    if not 0 < length <= asset_zip.ARCHIVE_BYTES:
        return handler.reply({"error": "资源包过大或为空。"}, status=413)
    with tempfile.TemporaryDirectory(prefix="tenon-pack-") as tmp:
        archive = Path(tmp) / "upload.zip"
        with archive.open("xb") as output:
            while length:
                block = handler.rfile.read(min(length, 1024**2))
                if not block:
                    raise ValueError("资源包上传中断。")
                length -= len(block)
                output.write(block)
        with idle(project):
            prefix = handler.headers.get("X-Tenon-Namespace", "")
            result = asset_packs.install(project.app, project.root, archive, preview, revision, prefix)
            if not preview:
                project.levels = files(project.root / "assets", ".tnm")
        handler.reply(result)
