"""Restore archives through the real local build queue and verify both ends of the patch."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from common import ROOT, EXE
from ide_host import live
sys.path.insert(0, str(ROOT / "editor/publish"))
from archives import compress
from products import artifacts, history


def stage(project):
    releases = project / "build/releases"
    clients = []
    for i in range(2):
        package = project.parent / f"clients{i}"
        out = releases / f"20261202-15310{i}-e10f33c0"
        out.mkdir(parents=True)
        for platform in ("web", "windows", "linux"):
            folder = package / platform
            (folder / "licenses").mkdir(parents=True)
            (folder / "licenses/Notice.txt").write_text("Terms\n")
            file = folder / {"web": "game.wasm", "linux": "game", "windows": "game.exe"}[platform]
            file.write_bytes(b"a" * 250000 + bytes([i]))
            if platform == "web":
                (folder / "index.html").write_text(f"Scene {i}")
            else:
                file.chmod(0o755)
            compress(folder, out, "Haven", platform, lambda: None)
        row = dict(id=out.name, target="all", files=artifacts(out, lambda: None),
                   created=f"2026-12-02 15:31:0{i}", created_us=i, settings={})
        (out / "release.json").write_text(json.dumps(row))
        clients.append(package)
    return clients


def wait(request, params, expected="done"):
    key = request("/run", params)["job"]["id"]
    for _ in range(450):
        data = request("/state")
        job = data["job"]
        assert key == job["id"]
        if job["state"] != "working":
            assert job["state"] == expected, job["log"]
            return data
        time.sleep(.08)
    raise TimeoutError("update queue stalled")


def check(project):
    subprocess.run([EXE, "init", project], check=True, timeout=45)
    inputs = stage(project)
    folder = project / "build/releases"
    new, old = history(folder)
    data = dict(target="patch", platform="all", base=old["id"], revision=new["id"])
    with live("editor", project) as request:
        for wrong in (dict(base=new["id"]), dict(revision="missing"), dict(platform="debug"),
                      dict(option=1), dict(platform=[])):
            request("/run", {**data, **wrong}, status=400)
        for platform in ("all", "web", "windows", "linux"):
            state = wait(request, dict(data, platform=platform))
            row = state["releases"][0]
            assert row["id"] == state["job"]["id"] and row["target"] == "patch"
            assert row["patch"]["verified"] and row["patch"]["layout"] == platform
            assert row["patch"]["reused_bytes"] == (3 if platform == "all" else 1) * (131072 + 6)
            url = "/files/" + row["id"] + "/"
            summary = request(url + "update.json")
            content = request(url + summary["patch"], raw=True)
            assert request(url + summary["patch"], raw=True) == content
            assert sha256(content).hexdigest() == summary["sha256"] == row["patch"]["sha256"]
            dirs = inputs if platform == "all" else [p / platform for p in inputs]
            manual = project.parent / (platform + ".tnp")
            subprocess.run([EXE, "patch", "create", *dirs, "-o", manual], check=True, timeout=30)
            assert manual.read_bytes() == content
        wrong = wait(request, dict(data, platform="linux-arm64"), "error")
        assert "平台" in wrong["job"]["log"]
        archive = next((folder / old["id"]).glob("*web.zip"))
        buf = archive.read_bytes()
        archive.write_bytes(bytes([buf[0] ^ 1]) + buf[1:])
        failed = wait(request, data, "error")
        assert "校验失败" in failed["job"]["log"]
        assert len(failed["releases"]) == 6 and len(history(folder)) == 6
        assert not list((project / "build").glob(".tenon-release-*"))
    with live("editor", project) as request:
        assert request("/state")["releases"][0]["patch"]["verified"]


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        check(Path(temp) / "Garden")
