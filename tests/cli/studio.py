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
import time
from urllib.parse import urlsplit, quote

from common import check, EXE, ROOT
sys.path.insert(0, str(ROOT / "editor/publish"))
from products import options  # noqa: E402


MOVIE = dict(target="video", width=320, fps=24, frames=6, backend="cpu",
             format="webm", tape=-1, quality="live", hud=True, shutter=180)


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
                    conn.request("POST", path, data if isinstance(data, bytes) else json.dumps(data), options)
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
    project = root / "午后 Game"
    subprocess.run([EXE, "init", project], check=True, timeout=10)
    scene = project / "assets/Light.tnm"
    scene.parent.mkdir()
    scene.write_text("level Light { entity Lens { type=camera; pos=1,1,3; target=0,0,0; } entity Sun { type=sphere; pos=0,0,0; } }\n")
    (project / "sources").mkdir()
    shutil.copy(ROOT / "samples/meridian/assets/fern_02/opacity.png", project / "sources/Leaf.png")
    (project / "tenon.imports").write_text(json.dumps({"schema":1, "rules":[
        {"tool":"mipmap","source":"sources/Leaf.png","output":"assets/gen/Leaf.tvt"}]}))
    (project / "takes").mkdir()
    replay = project / "takes/记录.tnr"
    replay.touch()
    assert options(dict(MOVIE, tape=0), [replay])[-2:] == ["--replay", str(replay)]
    with live(project) as (url, request):
        assert b'/frames/index.html' in request("/", raw=True)
        assert b'assets/Light.tnm' in request("/assets", raw=True)
        for name in ("index.html", "frames.css", "timing.js", "pacing.js", "trace.js", "timeline.js", "tile-users.js", "tiles.js", "details.js", "pacing-view.js", "viewer.js"):
            assert request("/frames/" + name, raw=True) == (ROOT / "editor/frames" / name).read_bytes()
        assert request("/project")["imports"] is True
        request("/run", {"target":"imports"})
        assert "1 updated" in finish(request)["job"]["log"]
        assert (project / "assets/gen/Leaf.tvt").is_file()
        assert "assets/gen/Leaf.tvt" in request("/packs/items")
        assert "sources/Leaf.png" not in request("/packs/items")
        archive = request("/packs/export", {"roots":["assets/Light.tnm"]}, raw=True)
        assert archive.startswith(b"PK")
        formats = {"Content-Type":"application/zip"}
        authored = {"roots":["assets/gen/Leaf.tvt"], "sources":True}
        source_zip = request("/packs/export", authored, raw=True)
        preview = request("/packs/preview", source_zip, headers=formats)
        assert preview["rules"][0]["tool"] == "mipmap" and not preview["update"]
        assert preview["reuse"] == ["assets/gen/Leaf.tvt", "sources/Leaf.png"]
        request("/packs/export", dict(authored, sources="1"), expect=400)
        request("/packs/export", {"roots":["main.bid"]}, expect=400)
        request("/packs/preview", archive, headers={**formats,"Origin":"null"}, expect=403)
        request("/packs/preview", archive, expect=403)
        request("/packs/preview", b"invalid", headers=formats, expect=400)
        assert request("/packs/preview", archive, headers=formats)["reuse"] == ["assets/Light.tnm"]
        request("/packs/import", archive, headers=formats, expect=400)
        request("/packs/import", archive, headers={**formats,"X-Tenon-Revision":"0"*64}, expect=400)
        proposal = dict(source="assets/Light.tnm", destination="assets/Art.tnm", preview=True)
        assert proposal["source"] in request("/resources")
        planned = request("/move", proposal)
        assert planned["preview"] and proposal["destination"] in planned["files"]
        request("/move", proposal, expect=403, headers={"Origin": "null"})
        request("/move", dict(proposal, preview=False), expect=400)
        request("/move", dict(proposal, preview=False, revision="stale"), expect=400)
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
        request("/packs/export", {"roots":["assets/Light.tnm"]}, expect=409)
        request("/run", MOVIE, expect=409)
        assert request("/cancel", {"id": "old"})["job"]["stage"] != "cancel"
        request("/cancel", {"id": job["id"]})
        assert finish(request, "cancelled")["releases"] == []
        assert not list((project / "build").glob(".tenon-release-*"))
        request("/run", {"target": "check", "platform": "linux"})
        finish(request)
        if shutil.which(os.environ.get("CHROME", "google-chrome")) and shutil.which("node") and subprocess.run(
                ["node", "-e", "process.exit(typeof WebSocket==='function'?0:1)"]).returncode == 0:
            other, pack = root / "Halls", root / "画廊.zip"
            subprocess.run([EXE, "init", other], check=True)
            (other / "assets/画廊").mkdir(parents=True)
            shutil.copy(scene, other / "assets/画廊/Light.tnm")
            subprocess.run([EXE, "assets", other, "--pack", "assets/画廊/Light.tnm", "-o", pack], check=True)
            subprocess.run(["node", Path(__file__).with_suffix(".mjs"), url, pack], check=True, timeout=90)
            assert (project / "assets/画廊/Light.tnm").read_bytes() == scene.read_bytes()
            assert (project / "assets/花园/绿叶/Green.tvt").is_file()
            assert not (project / "assets/植物").exists()
            assert not (project / "assets/gen/Leaf.tvt").exists()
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
