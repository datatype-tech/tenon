"""Serialize SDK operations for a single explicitly opened project."""
import json
import os
from pathlib import Path
import re
import secrets
import signal
import subprocess
import sys
import tempfile
import threading
import time

from archives import compress
from products import video_command, options, filename, history, artifacts, capture, preview_command

TOOLS = Path(__file__).resolve().parents[2] / "portable"

class Busy(ValueError):
    pass

class Stopped(Exception):
    pass

def directory(path):
    if path.is_symlink():
        raise ValueError(f"Expected a regular directory at {path.name}")
    path.mkdir(exist_ok=True)
    return path

class Jobs:
    def __init__(self, engine, project, tapes):
        self.engine, self.root, self.tapes = engine, project, tapes
        self.build = directory(project / "build")
        self.folder = directory(self.build / "releases")
        self.name = filename(project.name)
        self.releases = history(self.folder)
        self.lock = threading.RLock()
        self.running = self.process = None
        self.tools = []
        self.job = {"state": "idle"}
        self.abort = False

    def state(self):
        with self.lock:
            current = self.job.copy()
            if self.running:
                current["seconds"] = round(time.monotonic() - self.started, 1)
            return {"job": current, "releases": self.releases[:20], "tools": self.tools.copy()}

    def start(self, data):
        args = options(data, self.tapes, self.root)
        with self.lock:
            if self.running:
                raise Busy("已有任务正在进行")
            self.started = time.monotonic()
            self.abort = False
            target = data["target"]
            stamp = time.strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(4)
            self.job = {"id": stamp, "target": target, "state": "working", "stage": "prepare", "log": ""}
            if target == "preview":
                self.job.update(level=data.get("level"), source_debug="lines" in data)
            if target == "video":
                self.job.update(current=0, total=data["frames"])
            self.running = threading.Thread(target=self.worker, args=(data, args))
            self.running.start()
            return self.state()

    def stop(self, key):
        with self.lock:
            if self.running and (key is None or key == self.job["id"]):
                self.abort = True
                self.job["stage"] = "cancel"
                if self.process:
                    self.interrupt(self.process, signal.SIGINT)
                    timer = threading.Timer(2, self.interrupt, args=(self.process, signal.SIGKILL))
                    timer.daemon = True
                    timer.start()
            return self.running

    def interrupt(self, process, sig):
        with self.lock:
            if process is self.process:
                try:
                    os.killpg(process.pid, sig)
                except ProcessLookupError:
                    pass

    def check(self):
        if self.abort:
            raise Stopped()

    def stage(self, name):
        with self.lock:
            self.check()
            self.job["stage"] = name

    def write(self, text):
        with self.lock:
            self.job["log"] = (self.job["log"] + text)[-12000:]

    def run(self, *args, probe=False):
        with self.lock:
            self.check()
            cmd = [str(arg) for arg in args]
            self.write("$ " + " ".join([Path(cmd[0]).name, *cmd[1:]]) + "\n")
            env = dict(os.environ, TENON_VIDEO_PROGRESS="1", TENON_EDITOR_PREVIEW="1" if self.job["target"] == "preview" else "0")
            proc = subprocess.Popen(cmd, cwd=self.root, start_new_session=True, stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)
            self.process = proc
        raw = b""
        with proc, proc.stdout:
            for part in iter(lambda: proc.stdout.readline(8192), b""):
                match = re.fullmatch(rb"Tenon video frame ([0-9]{1,6})\n", part)
                if match and self.job["target"] == "video":
                    with self.lock:
                        self.job["current"] = int(match[1])
                    continue
                if probe:
                    raw = (raw + part)[-65536:]
                self.write(part.decode("utf8", "replace"))
        with self.lock:
            self.process = None
            self.check()
            if probe:
                self.tools.extend(json.loads(raw)["targets"])
            elif proc.returncode:
                raise ValueError(f"{Path(cmd[0]).name} 退出码 {proc.returncode}")

    def export(self, data, args, temp):
        task = data["target"]
        out = temp / "ready"
        out.mkdir()
        if task == "debug":
            self.stage("diagnose")
            extra, files = capture(out, self.name, data["tape"] < 0)
            self.run(self.engine, "run", self.root, "--release", *args, *extra)
            if not all(f.is_file() and f.stat().st_size for f in files):
                raise ValueError("Game did not write the full frame report")
        elif task == "video":
            self.stage("render")
            movie = out / (self.name + "." + data["format"])
            self.run(*video_command(self.engine, self.root, movie, data, args))
        else:
            self.stage("compile")
            staged = temp / "package"
            self.run(self.engine, "package", self.root, "--target", task, "-o", staged)
            self.stage("pack")
            for platform in (("web", "windows", "linux") if task == "all" else (task,)):
                path = staged / platform if task == "all" else staged
                compress(path, out, self.name, platform, self.check)
                if platform == "web":
                    self.run(sys.executable, "-B", TOOLS / "standalone.py", path)
                    (path / "offline.html").rename(out / (self.name + ".html"))
        self.stage("hash")
        row = {"target": task, "id": self.job["id"], "files": artifacts(out, self.check),
               "created_us": time.time_ns() // 1000, "created": time.strftime("%Y-%m-%d %H:%M:%S"), "settings": data}
        if data.get("tape", -1) >= 0:
            row["replay"] = self.tapes[data["tape"]].relative_to(self.root).as_posix()
        (out / "release.json").write_text(json.dumps(row, ensure_ascii=False, indent=2) + "\n",
                                           encoding="utf8")
        return out, row

    def worker(self, data, args):
        phase = "done"
        try:
            task = data["target"]
            if task == "doctor":
                with self.lock:
                    self.tools = []
                for platform in ("all", "video"):
                    self.stage(platform)
                    self.run(self.engine, "doctor", "--target", platform, "--json", probe=True)
                if not all(t["ok"] for t in self.tools):
                    raise ValueError("有构建工具不可用，请查看环境检查结果")
            elif task == "preview":
                self.stage("compile")
                preview_command(self.engine, self.root, args, self.run)
            elif task in ("check", "imports"):
                self.stage(task)
                command = ["assets", self.root, "--rebuild"] if task == "imports" else ["check", self.root, *args]
                self.run(self.engine, *command)
            else:
                directory(self.build)
                directory(self.folder)
                with tempfile.TemporaryDirectory(dir=self.build, prefix=".tenon-release-") as path:
                    out, row = self.export(data, args, Path(path))
                    with self.lock:
                        self.check()
                        out.rename(self.folder / row["id"])
                        self.releases.insert(0, row)
        except Stopped:
            phase = "cancelled"
        except Exception as error:
            phase = "error"
            self.write("\n" + str(error) + "\n")
        finally:
            with self.lock:
                self.job.update(state=phase, seconds=round(time.monotonic()-self.started, 1))
                self.running = self.process = None
