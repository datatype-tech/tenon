"""Reuse a headless Vulkan renderer across compatible editor drafts."""
import os
from pathlib import Path
import select
import socket
import subprocess
import tempfile
import threading
import time


class RenderWorker:
    """Keep at most one warm renderer per project. Concurrent work can run independently."""

    def __init__(self):
        self.lock = threading.Lock()
        self.child = self.channel = self.directory = self.log = None
        self.key = None
        self.count = 0

    def _release(self, cancel=False):
        if self.channel:
            self.channel.close()
            self.channel = None
        child = self.child
        if child:
            if cancel and child.poll() is None:
                child.kill()
            try:
                child.wait(timeout=2)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
            self.child = None
        if self.log:
            self.log.close()
            self.log = None
        if self.directory:
            self.directory.cleanup()
            self.directory = None
        self.key = None
        self.count = 0

    def close(self):
        with self.lock:
            self._release()

    def _reap(self, child):
        child.wait()
        with self.lock:
            if child is self.child:
                self._release()

    def _start(self, app, args, root):
        self.log = tempfile.TemporaryFile()
        self.channel, send = socket.socketpair()
        with send:
            env = dict(os.environ, TENON_PREVIEW_SOCKET=str(send.fileno()))
            self.child = subprocess.Popen([app, *args], cwd=root, env=env,
                                          pass_fds=(send.fileno(),), stdin=subprocess.DEVNULL,
                                          stdout=self.log, stderr=subprocess.STDOUT)
        threading.Thread(target=self._reap, args=(self.child,), daemon=True).start()

    def _finish(self, start, stop):
        deadline = time.monotonic() + 240
        message = bytearray()
        events = select.poll()
        events.register(self.channel, select.POLLIN)
        while len(message) < 3:
            if stop.is_set():
                return -1, "", False
            if time.monotonic() >= deadline:
                raise ValueError("本机渲染超过四分钟，请减小尺寸或帧数")
            if not events.poll(100):
                continue
            chunk = self.channel.recv(3-len(message))
            if not chunk:
                raise ConnectionError("本机预览进程已关闭")
            message.extend(chunk)
        if message[0] != ord("T") or message[2] > 1:
            raise ValueError("本机预览响应无效")
        end = os.fstat(self.log.fileno()).st_size
        offset = max(start, end-131072)
        tail = os.pread(self.log.fileno(), end-offset, offset).decode("utf-8", "replace").strip()
        return message[1], tail, bool(message[2])

    def _draw(self, app, folder, cmd, stop):
        def relative(arg):
            return arg.name if isinstance(arg, Path) and arg.parent == folder else str(arg)

        build = app.stat()
        args = tuple(map(relative, cmd))
        key = (app, build.st_ino, build.st_mtime_ns, args)
        if self.key != key or self.count >= 32 or self.child.poll() is not None:
            self._release()
            self.directory = tempfile.TemporaryDirectory(prefix="tenon-preview-")
            self.key = key
        root = Path(self.directory.name)
        for name in ("level.tnm", "display.json"):
            (root / name).write_bytes((folder / name).read_bytes())
        start = 0
        if self.child is None:
            self._start(app, args, root)
        else:
            start = os.fstat(self.log.fileno()).st_size
            self.channel.sendall(b"R")
        status, text, reused = self._finish(start, stop)
        if status or stop.is_set():
            self._release(cancel=stop.is_set())
        else:
            for name in ("preview.png", "trace.json"):
                os.replace(root / name, folder / name)
            if "--sequence" in args:
                os.replace(root / "frames", folder / "frames")
            self.count += 1
        return status, text, reused

    def draw(self, app, folder, args, stop):
        """An idle child may exit just as a request arrives. Allow one cold retry."""
        if stop.is_set() or not self.lock.acquire(blocking=False):
            return None
        try:
            try:
                return self._draw(app, folder, args, stop)
            except ConnectionError:
                self._release(cancel=True)
                return None
            except BaseException:
                self._release(cancel=True)
                raise
        finally:
            self.lock.release()
