"""Local project metadata and the optional scene editor child process."""
from pathlib import Path
import re
import selectors
import shutil
import subprocess
import sys
import tempfile
import threading

from jobs import Jobs, Busy


def files(root, suffix=None):
    if not root.is_dir() or root.is_symlink():
        return []
    return sorted(f for f in root.rglob("*") if not f.is_symlink() and f.is_file()
                  and (not suffix or f.suffix == suffix) and root in f.resolve().parents)


class Project:
    def __init__(self, engine, root):
        self.app, self.root = engine.resolve(), root.resolve(strict=True)
        for name in ("main.bid", "bid.mod"):
            f = self.root / name
            if not f.is_file() or f.is_symlink():
                raise ValueError("Expected main.bid and bid.mod in the opened project")
        self.title = self.root.name
        self.version = subprocess.check_output([self.app, "--version"], text=True, timeout=10).strip()
        self.levels = files(self.root / "assets", ".tnm")
        self.tapes = files(self.root / "takes", ".tnr")
        self.jobs = Jobs(self.app, self.root, self.tapes)
        self.editors = {}
        self.renders = {}
        self.renderer = None
        self.lock = threading.Lock()

    def about(self):
        assets = files(self.root / "assets")
        return {"title": self.title, "version": self.version, "assets": len(assets),
                "imports": (self.root / "tenon.imports").is_file(),
                "bytes": sum(f.stat().st_size for f in assets),
                "free": shutil.disk_usage(self.root).free,
                "levels": [p.relative_to(self.root).as_posix() for p in self.levels],
                "takes": [p.relative_to(self.root).as_posix() for p in self.tapes]}

    def level(self, index):
        if type(index) is not int or not 0 <= index < len(self.levels):
            raise ValueError("Unknown level")
        path = self.levels[index]
        if not path.is_file() or path.resolve() != path:
            raise ValueError("The level has moved")
        return path

    def cover(self, index):
        with self.lock, tempfile.TemporaryDirectory(prefix="tenon-cover-") as folder:
            path = Path(folder) / "view.png"
            subprocess.run([self.app, "render", "--scene", self.level(index), "--backend", "cpu",
                            "--tone", "filmic", "--quality", "live", "--headless",
                            "--width", "1152", "--height", "648", "--supersample", "2", "-o", path],
                           capture_output=True, cwd=self.root, check=True, timeout=120)
            return path.read_bytes()

    def resources(self):
        from library.graph import files
        return sorted(str(p.relative_to(self.root)) for group in ("assets", "sources")
                      for p in files(self.root / group) if p.suffix)

    def move(self, data):
        from library.moves import move
        preview = data.get("preview")
        revision = data.get("revision")
        if type(preview) is not bool or not preview and not isinstance(revision, str):
            raise ValueError("请先预览改动。")
        with self.lock, self.jobs.lock:
            if self.jobs.running:
                raise Busy("任务运行期间无法移动资源。")
            result = move(self.app, self.root, data.get("source"), data.get("destination"),
                          preview=preview, literals=data.get("literals", False), revision=revision)
            if not preview:
                self.levels = files(self.root / "assets", ".tnm")
            return result

    def edit(self, index):
        with self.lock:
            source = self.level(index)
            # A relocation can reorder levels and replace an editor's base.
            meta = source.stat()
            key = source, meta.st_ino, meta.st_mtime_ns
            if key in self.editors:
                proc, url = self.editors[key]
                if proc.poll() is None:
                    return url
                del self.editors[key]
            self.editors = {i: a for i, a in self.editors.items() if a[0].poll() is None}
            if len(self.editors) >= 8:
                raise Busy("当前工作区已打开八个关卡")
            script = Path(__file__).resolve().parent.parent / "serve.py"
            proc = subprocess.Popen([sys.executable, "-B", script, self.app, source],
                                    cwd=self.root, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT)
            try:
                with selectors.DefaultSelector() as selector:
                    selector.register(proc.stdout, selectors.EVENT_READ)
                    if not selector.select(150):
                        raise ValueError("关卡编辑器启动超时")
                line = proc.stdout.readline(1024).decode("utf8", "replace").strip()
                match = re.fullmatch(r"Tenon editor\s+(http://127\.0\.0\.1:\d+/)", line)
                if not match:
                    raise ValueError(line or "无法加载关卡")
                self.editors[key] = proc, match[1]
                return match[1]
            except BaseException:
                proc.kill()
                proc.wait()
                raise

    def close(self):
        current = self.jobs.stop(None)
        if current:
            current.join()
        with self.lock:
            for event in self.renders.values():
                event.set()
            for proc, _ in self.editors.values():
                proc.terminate()
                proc.wait()
                proc.stdout.close()
        if self.renderer:
            self.renderer.close()

    def product(self, key, name):
        jobs = self.jobs
        with jobs.lock:
            release = next((row for row in jobs.releases if row["id"] == key), None)
            if not release or name not in [f["name"] for f in release["files"]] + [
                    "SHA256SUMS.txt", "release.json"]:
                return None
            file = jobs.folder / key / name
            if file.is_file() and file.resolve() == file:
                return file
            return None
