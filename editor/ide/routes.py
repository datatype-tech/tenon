"""Loopback HTTP endpoints shared by Studio and Tenon Editor."""
import json
import mimetypes
import re
from pathlib import Path
import threading
from urllib.parse import parse_qs, quote, urlsplit

from library.graph import Graph
from .coedit import modify
from .incoming import incoming
from . import coedit, files, folders, history, language, preview, scene, writes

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


def interval(header, size):
    # Browsers seek in large Ogg/WAV and video assets. Unsupported units and
    # multipart requests fall back to the normal full response.
    match = re.fullmatch(r"bytes=([0-9]{0,20})-([0-9]{0,20})", header.strip(), re.I)
    if not match or not any(match.groups()):
        return None
    start, last = match.groups()
    if not start:
        return max(0, size - int(last)), size
    return int(start), min(size, int(last) + 1) if last else size


def media(handler, path, download):
    if download:
        return handler.transfer(path, False)
    if files.kind(path) not in files.INLINE:
        raise ValueError("此资源仅支持下载")
    with path.open("rb") as stream:
        size = stream.seek(0, 2)
        chunk = None if handler.headers.get("If-Range") else interval(handler.headers.get("Range", ""), size)
        start, end = chunk or (0, size)
        if chunk and start >= end:
            handler.send_response(416)
            handler.send_header("Content-Range", f"bytes */{size}")
            handler.send_header("Content-Length", "0")
            handler.end_headers()
            return
        handler.send_response(206 if chunk else 200)
        if chunk:
            handler.send_header("Content-Range", f"bytes {start}-{end - 1}/{size}")
        # Keep media responses inert on direct navigation.
        handler.send_header("Accept-Ranges", "bytes")
        handler.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
        handler.send_header("Content-Type", mimetypes.guess_type(path.name)[0] or "application/octet-stream")
        handler.send_header("Content-Length", str(end - start))
        handler.send_header("Content-Disposition", "inline; filename*=UTF-8''" + quote(path.name))
        handler.end_headers()
        stream.seek(start)
        while start < end:
            block = stream.read(min(262144, end - start))
            if not block:
                return
            handler.wfile.write(block)
            start += len(block)


def get(handler, project, url):
    page = url.path[len("/editor/"):] or "index.html"
    if page == "nav-panel.js":
        from navigation import pack
        return handler.reply(pack.panel().encode("utf8"), "text/javascript")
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
        return handler.reply({**listing(project), "hub": getattr(handler.server, "hub", ""),
                              "desktop": bool(getattr(handler.server, "session", None))})
    if page == "api/document":
        return handler.reply(files.document(root, name))
    if page == "api/adapters":
        from adapter_release import inventory
        return handler.reply(inventory())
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


def post(handler, project, length):
    url = urlsplit(handler.path)
    endpoint = url.path[len("/editor/api/"):]
    if endpoint == "team-inbox":
        from team import api
        return api.receive(handler, project, length)
    if endpoint == "folder":
        name = parse_qs(url.query, max_num_fields=4).get("path", [None])[0]
        with incoming(handler, length, folders.BATCH_LIMIT) as source, modify(project):
            result = folders.upload(project.root, name, source, length)
        return handler.reply(result)
    if endpoint == "upload":
        if not 0 <= length <= files.UPLOAD_LIMIT:
            return handler.reply({"error": "每个文件最多 128 MiB"}, status=413)
        name = parse_qs(url.query, max_num_fields=4).get("path", [None])[0]
        with incoming(handler, length, files.UPLOAD_LIMIT) as source, modify(project):
            result = writes.create(project.root, name, stream=source, size=length)
        return handler.reply(result)
    if not 0 < length <= 32 << 20:
        return handler.reply({"error": "请求超过 32 MiB"}, status=413)
    data = json.loads(handler.rfile.read(length))
    if not isinstance(data, dict):
        raise ValueError("需要一个 JSON 对象")
    if endpoint == "coedit":
        return handler.reply(coedit.request(project, data))
    if endpoint == "team":
        from team import api
        return api.respond(handler, project, data, modify)
    if endpoint == "check":
        with COMPILER:
            result = language.check(project, data)
    elif endpoint in {"grid", "cluster"}:
        from . import cluster, grid
        with RENDER, modify(project):
            result = (grid if endpoint == "grid" else cluster).request(project, data)
    elif endpoint == "navigation":
        from . import nav_tools
        with RENDER:
            result = nav_tools.solve(project, data)
    elif endpoint in {"effects", "physics"}:
        from . import effects, physics
        compute = physics.preview if endpoint == "physics" else effects.preview
        return effects.respond(handler, project, data, RENDER, compute)
    elif endpoint == "model":
        with RENDER:
            result = scene.model(project, data)
    elif endpoint == "native":
        from . import native_render
        result = native_render.request(project, data, RENDER)
    elif endpoint == "scene":
        with RENDER:
            result = scene.scene(project, data)
    elif endpoint == "runtime":
        result = preview.runtime(handler.server, data.get("id"), data.get("peers"))
    elif endpoint == "multiplayer":
        result = preview.multiplayer(handler.server, data)
    elif endpoint in {"save", "create", "rename", "duplicate", "trash", "restore", "publish"}:
        with modify(project):
            result = scene.publish(project, data) if endpoint == "publish" else writes.operation(project, endpoint, data)
    else:
        return handler.reply({"error": "未知的编辑器操作"}, status=404)
    return handler.reply(result)
