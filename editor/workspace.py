"""One level, one undo stack. Drafts and preview files live outside assets/."""
import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import threading

from library.prefab import Library, OPS


class Conflict(ValueError):
    """A stale browser tab or external file change."""


def engine(*args):
    result = subprocess.run(args, capture_output=True, timeout=240)
    if result.returncode:
        detail = result.stderr or result.stdout or b"Preview failed"
        raise ValueError(detail.decode("utf-8", "replace").strip()[-1800:])
    return result.stdout


class Draft:
    """Render and patch a caller-owned in-memory level."""
    def __init__(self, app, level, width, height):
        self.app = app
        self.level = level.parent.resolve() / level.name
        self.library = Library(app, self.level)
        self.size = ["--width", str(width), "--height", str(height)]

    def preview(self, source, photo=False, timeline=None, *, image_only=False):
        with tempfile.TemporaryDirectory(prefix="tenon-edit-") as temp:
            folder = Path(temp)
            draft = folder / self.level.name
            draft.write_bytes(source)
            report = folder / "inspection.html"
            mode = ["--quality", "photo", "--spp", "4"] if photo else ["--quality", "live"]
            if timeline:
                path, content, seconds = timeline
                cut = folder / "timeline.json"
                cut.write_bytes(content)
                mode += ["--timeline", path, "--timeline-draft", cut, "--time", str(seconds), "--once", "--no-hud"]
            image = folder / "preview.png"
            if not image_only:
                mode += ["--inspect", report]
            engine(self.app, "render", "--scene", self.level, "--draft", draft, "--headless",
                   "--backend", "cpu", *mode, "--tone", "filmic", *self.size, "-o", image)
            return (image if image_only else report).read_bytes()

    def apply(self, source, changes):
        if not isinstance(changes, list) or not 1 <= len(changes) <= 64:
            raise ValueError("Expected a list of 1–64 edits")
        result = source
        with tempfile.TemporaryDirectory(prefix="tenon-patch-") as temp:
            folder = Path(temp)
            draft = folder / self.level.name
            request = folder / "change.json"
            for change in changes:
                if isinstance(change, dict) and change.get("op") in OPS:
                    result = self.library.patch(result, change)
                else:
                    draft.write_bytes(result)
                    request.write_text(json.dumps(change, allow_nan=False), encoding="utf-8")
                    result = engine(self.app, "edit", draft, "--apply", request)
                if not result or len(result) > 8 * 1024 * 1024:
                    raise ValueError("Invalid or oversized edit")
        return result


class Workspace(Draft):
    def __init__(self, app, level, width, height):
        super().__init__(app, level, width, height)
        self.lock = threading.Lock()
        self.revision = self.cursor = 0
        self.saved = self.read()
        self.history = [self.saved]
        self.view = self.preview(self.saved)

    def read(self):
        if self.level.is_symlink() or not self.level.is_file() or self.level.suffix != ".tnm":
            raise ValueError("Expected a regular .tnm level")
        source = self.level.read_bytes()
        if len(source) > 8 * 1024 * 1024:
            raise ValueError("Level is too large for interactive editing")
        source.decode("utf-8")
        return source

    def state(self):
        return {"level": self.level.name, "revision": self.revision,
                "dirty": self.history[self.cursor] != self.saved,
                "undo": self.cursor > 0, "redo": self.cursor + 1 < len(self.history)}

    def patch(self, changes):
        return self.apply(self.history[self.cursor], changes)

    def require_current(self):
        if self.read() != self.saved:
            raise Conflict("关卡已在外部修改。请下载草稿后重新载入，磁盘上的文件未改变。")

    def save(self):
        self.require_current()
        source = self.history[self.cursor]
        if source == self.saved:
            return
        # Stage alongside the level so rename remains atomic across mount points.
        mode = stat.S_IMODE(self.level.stat().st_mode)
        temp = None
        try:
            with tempfile.NamedTemporaryFile(prefix=".tenon-", dir=self.level.parent, delete=False) as out:
                temp = Path(out.name)
                out.write(source)
                out.flush()
                os.fchmod(out.fileno(), mode)
                os.fsync(out.fileno())
            self.require_current()
            os.replace(temp, self.level)
            self.saved = source
        finally:
            if temp:
                temp.unlink(missing_ok=True)

    def update(self, request):
        if not isinstance(request, dict) or request.get("revision") != self.revision:
            raise Conflict("其他页面已经更新了草稿，请刷新当前页面。")
        action = request.get("action")
        if action == "save":
            self.save()
        elif action == "publish":
            self.require_current()
            self.library.publish(self.library.document(self.history[self.cursor]), request.get("changes"))
        elif action == "apply":
            draft = self.patch(request.get("changes"))
            if draft == self.history[self.cursor]:
                return self.state()
            # Only commit a group of changes after the engine has loaded all
            # resources and rendered it. A bad light or transform keeps the old view.
            view = self.preview(draft)
            del self.history[self.cursor+1:]
            self.history.append(draft)
            while len(self.history) > 64 or sum(map(len, self.history)) > 32 * 1024 * 1024:
                self.history.pop(0)
            self.view = view
            self.cursor = len(self.history)-1
        elif action in ("undo", "redo"):
            index = self.cursor + (1 if action == "redo" else -1)
            if not 0 <= index < len(self.history):
                raise ValueError("No more history")
            self.view = self.preview(self.history[index])
            self.cursor = index
        elif action in ("refresh", "photo"):
            self.view = self.preview(self.history[self.cursor], action == "photo")
        elif action == "reload":
            source = self.read()
            self.view = self.preview(source)
            self.saved = source
            self.history = [source]
            self.cursor = 0
        else:
            raise ValueError("Unknown editor action")
        self.revision += 1
        return self.state()
