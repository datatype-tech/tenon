"""Lifetime and browser handoff for the installed project's desktop shortcut."""
from contextlib import contextmanager
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time
import webbrowser

from serve import Handler


class Session:
    """Keep the SDK alive while pages send heartbeats or a request is still running."""

    def __init__(self, timeout=1200):
        self.timeout = timeout
        self.last = time.monotonic()
        self.active = 0
        self.lock = threading.Lock()

    @contextmanager
    def request(self):
        with self.lock:
            self.active += 1
        try:
            yield
        finally:
            with self.lock:
                self.active -= 1
                self.last = time.monotonic()

    def idle(self, projects):
        with self.lock:
            if self.active or time.monotonic() - self.last < self.timeout:
                return False
            return not any(child.project.jobs.running for child in projects.values())


class LocalServer(ThreadingHTTPServer):
    """Share one activity clock between the workspace and all open projects."""

    def __init__(self, port, handler, session=None):
        super().__init__(("127.0.0.1", port), handler)
        self.session = session
        self.host = "127.0.0.1:" + str(self.server_port)

    def process_request_thread(self, request, client_address):
        if self.session is None:
            return super().process_request_thread(request, client_address)
        with self.session.request():
            return super().process_request_thread(request, client_address)


class ProjectHandler(Handler):
    def do_GET(self):
        if self.path == "/heartbeat" and self.server.session and self.headers.get("Host") == self.server.host:
            return self.reply({"ok": True})
        return super().do_GET()


def workspace(args):
    """Explicit workspace paths must already exist. Only the desktop default is created."""
    if args.projects:
        return args.projects.resolve(strict=True)
    root = Path.home() / "Tenon Projects"
    if root.is_symlink():
        raise ValueError("Choose a workspace with --projects")
    root.mkdir(mode=0o700, exist_ok=True)
    return root.resolve(strict=True)


def browser(url):
    """Use the Windows browser from WSL. Other hosts use their configured browser."""
    if os.environ.get("WSL_INTEROP") or os.environ.get("WSL_DISTRO_NAME"):
        for name in ("wslview", "explorer.exe"):
            command = shutil.which(name)
            if command:
                subprocess.Popen([command, url], stdin=subprocess.DEVNULL,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return
    if not webbrowser.open(url):
        raise OSError("Open this workspace manually with tenon editor --projects")


def run(server, args):
    url = "http://" + server.host + "/"
    print("Tenon projects   " + url, flush=True)
    if server.session is None:
        return server.serve_forever()
    if not args.no_open:
        browser(url)
    server.timeout = 2
    while not server.session.idle(server.projects):
        server.handle_request()
