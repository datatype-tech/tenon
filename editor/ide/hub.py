"""Manage direct children of an explicitly selected workspace. No general path picker."""
from pathlib import Path
import json
import mimetypes
import signal
import subprocess
import threading
from urllib.parse import parse_qs, urlsplit

from library.move_tree import portable
from project import Project
from serve import Handler
from . import desktop, files, folders, preview, routes
from .incoming import incoming
from .presets import TEMPLATES, PREVIEWS

STATIC = {"hub.html", "hub.css", "hub.js", "hub-text.js", "mark.svg", "base.css",
          "icons.js", "project-language.js", "vendor.js", "archive.js", "archive-worker.js", "zip-layout.js",
          "project-import.js", "hub-import.js", "hub-import.css"}


def game(folder):
    return (folder.is_dir() and not folder.is_symlink() and files.valid(folder.name) and
            all((folder / n).is_file() and not (folder / n).is_symlink() for n in ("main.bid", "bid.mod")))


def inventory(root):
    """Report only direct, readable Tenon projects. Ignore a concurrently removed folder."""
    for child in sorted(root.iterdir()):
        try:
            if game(child):
                paths = (child / part for part in ("main.bid", "bid.mod", "game.bid", "assets"))
                stamp = max(p.lstat().st_mtime_ns for p in paths if p.exists())
                yield {"name": child.name, "time": stamp // 10**6}
        except (OSError, ValueError):
            continue


class Hub(Handler):
    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            return self.reply({}, status=403)
        path = urlsplit(self.path).path
        if path == "/projects":
            root = self.server.root
            return self.reply({"root": root.name, "path": str(root), "templates": TEMPLATES,
                               "items": list(inventory(root)), "language": self.server.language,
                               "display": "~/Tenon Projects" if root == Path.home() / "Tenon Projects" else str(root),
                               "version": self.server.version, "desktop": bool(self.server.session)})
        if path == "/heartbeat" and self.server.session:
            return self.reply({"ok": True})
        if path.startswith("/preview/"):
            image = PREVIEWS.get(path.removeprefix("/preview/"))
            if image and not image.is_symlink() and image.is_file():
                return self.reply(image.read_bytes(), "image/png")
        if path == "/" or path[1:] in STATIC:
            file = routes.STATIC["hub.html" if path == "/" else path[1:]]
            return self.reply(file.read_bytes(), mimetypes.guess_type(file.name)[0])
        return self.reply({}, status=404)

    def receive_project(self, query):
        """Accept a checked project stream from the local workspace, without launching it."""
        if self.headers.get_content_type() != "application/octet-stream":
            return self.reply({}, status=415)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 4 < length <= folders.PROJECT_LIMIT:
                return self.reply({}, status=413)
            with incoming(self, length, folders.PROJECT_LIMIT) as source:
                args = parse_qs(query, max_num_fields=1, strict_parsing=True, errors="strict")
                name = args.get("name", [""])[0]
                result = folders.upload(self.server.root, name, source, length, project=True, lock=self.server.lock)
            return self.reply(result)
        except (OSError, ValueError, RecursionError) as error:
            return self.reply({"error": str(error)}, status=400)

    def do_POST(self):
        host = self.server.host
        if self.headers.get("Host") != host or self.headers.get("Origin") != "http://" + host:
            return self.reply({}, status=403)
        if self.path.startswith("/import?"):
            return self.receive_project(self.path.partition("?")[2])
        if self.headers.get_content_type() != "application/json" or self.path not in ("/create", "/open"):
            return self.reply({}, status=403)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 1 <= size <= 4096:
                return self.reply({}, status=413)
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError("需要项目名")
            with self.server.lock:
                lang = data.get("language", self.server.language)
                if lang not in ("en", "zh"):
                    raise ValueError("Expected en or zh")
                url = self.open_project(data.get("name"), data.get("template"), lang)
            self.reply({"url": url})
        except (OSError, ValueError, RecursionError, subprocess.SubprocessError) as error:
            self.reply({"error": str(error)}, status=400)

    def open_project(self, name, template, lang):
        if not isinstance(name, str) or "/" in name or not files.valid(name):
            raise ValueError("请填写有效的项目文件夹名")
        s = self.server
        path = s.root / name
        if self.path == "/create":
            portable(name)
            if path.exists() or path.is_symlink() or template not in TEMPLATES:
                raise ValueError("项目已经存在或模板名无效")
            result = subprocess.run([s.engine, "init", path, "--template", template], cwd=s.root,
                                    capture_output=True, timeout=120)
            if result.returncode:
                raise ValueError((result.stderr or result.stdout).decode("utf8", "replace")[-800:])
        if not game(path):
            raise ValueError("没有找到项目入口 main.bid 和 bid.mod")
        if path not in s.projects:
            project = Project(s.engine, path)
            child = desktop.LocalServer(0, desktop.ProjectHandler, s.session)
            child.project = project
            threading.Thread(target=child.serve_forever, daemon=True).start()
            s.projects[path] = child
        s.projects[path].hub = "http://" + s.host + "/?lang=" + lang
        suffix = "?lang=en" if lang == "en" else ""
        return "http://" + s.projects[path].host + "/editor/" + suffix


def launch(args):
    root = desktop.workspace(args)
    if not root.is_dir():
        raise ValueError("请选择工作区目录")
    session = desktop.Session() if args.desktop else None
    with desktop.LocalServer(args.port, Hub, session) as server:
        server.version = subprocess.check_output([args.engine, "--version"], text=True, timeout=10).strip()
        server.language = args.lang
        server.engine, server.root = args.engine.resolve(), root
        server.projects, server.lock = {}, threading.Lock()
        signal.signal(signal.SIGTERM, signal.default_int_handler)
        try:
            desktop.run(server, args)
        finally:
            with server.lock:
                for child in server.projects.values():
                    child.shutdown()
                    preview.close(child)
                    child.server_close()
                    child.project.close()
