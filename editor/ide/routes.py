"""Loopback HTTP endpoints shared by Studio and Tenon Editor."""
from contextlib import contextmanager
import json
import mimetypes
from pathlib import Path
import threading
from urllib.parse import parse_qs, quote, urlsplit

from jobs import Busy
from project import files as list_files
from library.graph import Graph
from . import files, folders, history, language, preview, scene, writes

WEB = Path(__file__).with_name("web")
STATIC = {f.name: f for f in WEB.iterdir() if not f.is_symlink() and f.suffix in {".js", ".css", ".html", ".txt"}}
STATIC.update({f.name: f for f in WEB.glob("finish-*.png") if f.is_file() and not f.is_symlink()})
STATIC["motion-rules.js"] = WEB.parents[1] / "motion/rules.js"
STATIC["mark.svg"] = files.SDK / "portable/web/mark.svg"
for module in ("axes.js", "axis-math.js", "fields.js"):
    STATIC[module] = WEB.parents[1] / module
RENDER = threading.Semaphore(2)
COMPILER = threading.Semaphore(1)


def listing(project):
    entries = list(files.tree(project.root))
    return {"id": files.digest(str(project.root).encode())[:24], "title": project.title,
            "version": project.version, "items": entries}


def media(handler, path, download):
    size = path.stat().st_size
    if download:
        return handler.transfer(path, False)
    if files.kind(path) not in files.INLINE:
        raise ValueError("此资源仅支持下载")
    # The media response has no document privileges even on direct navigation.
    handler.send_response(200)
    handler.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
    handler.send_header("Content-Type", mimetypes.guess_type(path.name)[0] or "application/octet-stream")
    handler.send_header("Content-Length", str(size))
    handler.send_header("Content-Disposition", "inline; filename*=UTF-8''" + quote(path.name))
    handler.end_headers()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(262144), b""):
            handler.wfile.write(block)


def get(handler, project, url):
    page = url.path[len("/editor/"):] or "index.html"
    if page in STATIC:
        file = STATIC[page]
        if page == "looks-worker.js":
            data = file.read_bytes()
            handler.send_response(200)
            handler.send_header("Content-Type", "text/javascript; charset=utf-8")
            handler.send_header("Content-Length", str(len(data)))
            handler.send_header("Cross-Origin-Embedder-Policy", "require-corp")
            handler.send_header("Content-Security-Policy",
                                "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'")
            handler.end_headers()
            return handler.wfile.write(data)
        if page == "index.html":
            handler.send_response(200)
            handler.send_header("Cross-Origin-Opener-Policy", "same-origin")
            handler.send_header("Cross-Origin-Embedder-Policy", "require-corp")
            handler.send_header("Content-Type", "text/html; charset=utf-8")
            handler.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; "
                                "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; "
                                "font-src 'self' blob:; frame-src http://127.0.0.1:*; base-uri 'none'; object-src 'none'")
            body = file.read_bytes()
            handler.send_header("Content-Length", str(len(body)))
            handler.end_headers()
            return handler.wfile.write(body)
        return handler.reply(file.read_bytes(), mimetypes.guess_type(file.name)[0])
    query = parse_qs(url.query, max_num_fields=12)
    name = query.get("path", [None])[0]
    root = project.root
    if page == "api/tree":
        return handler.reply({**listing(project), "hub": getattr(handler.server, "hub", "")})
    if page == "api/document":
        return handler.reply(files.document(root, name))
    if page == "api/sdk":
        return handler.reply(language.sdk())
    if page == "api/sources":
        return handler.reply(language.sources(root))
    if page in {"api/media", "api/download"}:
        return media(handler, files.locate(root, name, sdk=True), page == "api/download")
    if page == "api/thumbnail":
        with RENDER:
            return handler.reply(scene.thumbnail(project, name, "large" in query), "image/png")
    if page == "api/history":
        with project.lock:
            return handler.reply(history.snapshots(root, name, query.get("id", [None])[0]))
    if page == "api/trash":
        with project.lock:
            return handler.reply(history.trash(root))
    if page == "api/graph":
        with project.lock:
            return handler.reply(Graph(project.app, root, root / "assets").scan())
    return handler.reply({"error": "未知的编辑器地址"}, status=404)


@contextmanager
def modify(project):
    with project.lock, project.jobs.lock:
        if project.jobs.running:
            raise Busy("构建正在读取工程，请等任务结束再更改磁盘文件")
        yield
        project.levels = list_files(project.root / "assets", ".tnm")
        project.tapes[:] = list_files(project.root / "takes", ".tnr")


def post(handler, project, length):
    url = urlsplit(handler.path)
    endpoint = url.path[len("/editor/api/"):]
    if endpoint == "folder":
        name = parse_qs(url.query, max_num_fields=4).get("path", [None])[0]
        with modify(project):
            result = folders.upload(project.root, name, handler.rfile, length)
        return handler.reply(result)
    if endpoint == "upload":
        if not 0 <= length <= files.UPLOAD_LIMIT:
            return handler.reply({"error": "每个文件最多 128 MiB"}, status=413)
        name = parse_qs(url.query, max_num_fields=4).get("path", [None])[0]
        with modify(project):
            result = writes.create(project.root, name, stream=handler.rfile, size=length)
        return handler.reply(result)
    if not 0 < length <= 32 << 20:
        return handler.reply({"error": "请求超过 32 MiB"}, status=413)
    data = json.loads(handler.rfile.read(length))
    if not isinstance(data, dict):
        raise ValueError("需要一个 JSON 对象")
    if endpoint == "check":
        with COMPILER:
            result = language.check(project, data)
    elif endpoint == "model":
        with RENDER:
            result = scene.model(project, data)
    elif endpoint == "scene":
        with RENDER:
            result = scene.scene(project, data)
    elif endpoint == "runtime":
        result = preview.runtime(handler.server, data.get("id"))
    elif endpoint in {"save", "create", "rename", "duplicate", "trash", "restore", "publish"}:
        with modify(project):
            result = scene.publish(project, data) if endpoint == "publish" else writes.operation(project, endpoint, data)
    else:
        return handler.reply({"error": "未知的编辑器操作"}, status=404)
    return handler.reply(result)
