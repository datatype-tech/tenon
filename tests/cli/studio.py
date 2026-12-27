"""Run the publishing panel, including the real project tools and a relocated release."""
from contextlib import closing, contextmanager
import hashlib
import http.client
import json
import os
from pathlib import Path
import selectors
import shutil
import signal
import subprocess
import sys
import tarfile
import time
from urllib.parse import urlsplit, quote
import zipfile

from common import check, EXE, ROOT
sys.path.insert(0, str(ROOT / "editor/publish"))
from products import artifacts, compress, filename, history, options  # noqa: E402


MOVIE = dict(target="video", width=320, fps=24, frames=6, backend="cpu",
             format="webm", tape=-1, quality="live", hud=True, shutter=180)


def archives(root):
    assert filename("...") == filename("CON") == "Game"
    package = root / "package"
    package.mkdir()
    (package / "index.html").write_text("Game")
    output = root / "releases/20260101-131722-12345678"
    output.mkdir(parents=True)
    for target in ("linux", "linux-live", "windows", "web"):
        compress(package, output, "Build", target, lambda: None)
    for target in ("linux", "linux-live"):
        with tarfile.open(output / f"Build-{target}-x86_64.tar.gz") as data:
            assert data.getnames() == ["Build/index.html"]
    with zipfile.ZipFile(output / "Build-web.zip") as data:
        assert data.namelist() == ["index.html"]
    with zipfile.ZipFile(output / "Build-windows-x86_64.zip") as data:
        assert data.namelist() == ["Build/index.html"]
    row = dict(id=output.name, target="all", created="2026-01-01 13:17:22", files=artifacts(output, lambda: None))
    meta = output / "release.json"
    meta.write_text(json.dumps(row))
    assert history(output.parent) == [row]
    (output / "Build-web.zip").write_bytes(b"partial")
    assert history(output.parent) == []
    meta.write_text("{}")
    assert history(output.parent) == []
    # Same-second builds must reopen in publication order, including
    # when the limit cuts through a group of identical timestamps.
    newest = []
    for i in range(22):
        dest = output.parent / ("20260101-131723-%08x" % (40 - i))
        dest.mkdir()
        (dest / "run.tnr").write_text(str(i))
        item = dict(row, target="debug", files=artifacts(dest, lambda: None), id=dest.name, created_us=400 + i)
        (dest / "release.json").write_text(json.dumps(item))
        newest.insert(0, item)
    assert history(output.parent) == newest[:20]


@contextmanager
def live(project):
    server = subprocess.Popen([EXE, "studio", project], stdout=subprocess.PIPE, text=True,
                              start_new_session=True)
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(server.stdout, selectors.EVENT_READ)
            assert selector.select(timeout=30)
        url = server.stdout.readline().split()[-1]
        assert url.startswith("http://127.0.0.1:")

        def request(path, data=None, expect=200, headers=None, raw=False):
            with closing(http.client.HTTPConnection(urlsplit(url).netloc, timeout=35)) as conn:
                options = {"Content-Type": "application/json", "Origin": url.rstrip("/")}
                options.update(headers or {})
                if data is None:
                    conn.request("GET", path, headers=options)
                else:
                    conn.request("POST", path, json.dumps(data), options)
                response = conn.getresponse()
                body = response.read()
                assert response.status == expect, (response.status, path, body[:512])
                return body if raw else json.loads(body)
        yield url, request
    finally:
        if server.poll() is None:
            os.killpg(server.pid, signal.SIGINT)
        server.wait(timeout=8)


def finish(request, expected="done"):
    for _ in range(900):
        current = request("/state")
        if current["job"]["state"] != "working":
            assert current["job"]["state"] == expected, current
            return current
        time.sleep(.1)
    raise AssertionError("Publishing operation timed out")


def diagnose(request, replay):
    debug = dict(MOVIE, target="debug")
    del debug["format"]

    def capture(data):
        request("/run", data)
        row = finish(request)["releases"][0]
        assert row["target"] == "debug"
        base = "/files/" + row["id"] + "/"
        return {Path(f["name"]).suffix: request(base + quote(f["name"]), raw=True) for f in row["files"]}

    original = capture(debug)
    assert set(original) == {".html", ".png", ".json", ".tnr"}
    assert b'id="channels"' in original[".html"] and original[".tnr"].startswith(b"TENON ")
    events = json.loads(original[".json"])["traceEvents"]
    assert [e["args"]["frame"] for e in events if e["name"] == "trace"] == list(range(debug["frames"]))
    replay.write_bytes(original[".tnr"])
    again = capture(dict(debug, tape=0))
    assert set(again) == {".html", ".png", ".json"}
    assert again[".png"] == original[".png"]


def studio(root):
    archives(root)
    project = root / "午后 Game"
    subprocess.run([EXE, "init", project], check=True, timeout=10)
    scene = project / "assets/Light.tnm"
    scene.parent.mkdir()
    scene.write_text("level Light { entity Lens { type=camera; pos=1,1,3; target=0,0,0; } entity Sun { type=sphere; pos=0,0,0; } }\n")
    (project / "takes").mkdir()
    replay = project / "takes/记录.tnr"
    replay.touch()
    assert options(dict(MOVIE, tape=0), [replay])[-2:] == ["--replay", str(replay)]
    with live(project) as (url, request):
        assert request("/project")["levels"] == ["assets/Light.tnm"]
        assert request("/project")["takes"] == ["takes/记录.tnr"]
        request("/edit", {"level": 1}, expect=400)
        editor = request("/edit", {"level": 0})
        assert editor["url"].startswith("http://127.0.0.1:") and editor == request("/edit", {"level": 0})
        assert request("/cover/0.png", raw=True).startswith(b"\x89PNG")
        assert request("/state")["releases"] == []
        request("/run", {"target": "check"}, expect=403, headers={"Origin": "null"})
        for data in (dict(MOVIE, frames=0), dict(MOVIE, width=321), dict(MOVIE, hud=0),
                     dict(MOVIE, tape=1), dict(MOVIE, shutter=361), {"target": "web", "path": str(root)},
                     {"target": "check", "platform": "other"}):
            request("/run", data, expect=400)
        job = request("/run", {"target": "linux"})["job"]
        assert job["state"] == "working"
        request("/run", MOVIE, expect=409)
        assert request("/cancel", {"id": "old"})["job"]["stage"] != "cancel"
        request("/cancel", {"id": job["id"]})
        assert finish(request, "cancelled")["releases"] == []
        assert not list((project / "build").glob(".tenon-release-*"))
        request("/run", {"target": "check", "platform": "linux"})
        finish(request)
        if shutil.which(os.environ.get("CHROME", "google-chrome")) and shutil.which("node") and subprocess.run(
                ["node", "-e", "process.exit(typeof WebSocket==='function'?0:1)"]).returncode == 0:
            subprocess.run(["node", Path(__file__).with_suffix(".mjs"), url], check=True, timeout=75)
        diagnose(request, replay)
        if not (os.environ.get("TENON_FFMPEG") or shutil.which("ffmpeg")):
            return
        request("/run", MOVIE)
        status = finish(request)
        assert status["job"]["current"] == status["job"]["total"] == 6
        row = status["releases"][0]
        assert len(status["releases"]) == 3 and row["target"] == "video"
        item, = row["files"]
        assert item["name"].endswith(".webm")
        (project / "main.bid").write_text("broken")
        request("/run", MOVIE)
        assert finish(request, "error")["releases"] == status["releases"]
    with live(project.rename(root / "Moved")) as (_, request):
        moved = request("/state")["releases"]
        assert moved == status["releases"], (moved, status["releases"])
        base = "/files/" + row["id"] + "/"
        assert request(base + "release.json") == row
        assert item["sha256"] in request(base + "SHA256SUMS.txt", raw=True).decode()
        media = base + quote(item["name"])
        video = request(media, raw=True)
        assert len(video) == item["bytes"] and hashlib.sha256(video).hexdigest() == item["sha256"]
        assert request(media + "?preview", headers={"Range": "bytes=3-11"}, expect=206, raw=True) == video[3:12]
        request(media, headers={"Range": f"bytes={len(video)}-"}, expect=416)
        request(base + "missing", expect=404)


check({"studio": studio})
