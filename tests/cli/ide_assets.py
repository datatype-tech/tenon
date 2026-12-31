"""Batch import a game model, its geometry and textures through the local editor."""
from io import BytesIO
import json
import os
import shutil
import time
import struct
import subprocess
import sys

from common import EXE, ROOT, check
from ide_host import live


def pack(files):
    entries = [{"path": name, "size": len(data)} for name, data in files]
    manifest = json.dumps(entries).encode()
    return struct.pack("<I", len(manifest)) + manifest + b"".join(data for _, data in files)


def folders(api, root):
    dest = root / "assets/Collection"
    mime = {"Content-Type": "application/octet-stream"}

    def send(data, status):
        return api("folder?path=assets/Collection", data, status, headers=mime)

    model = root / "assets/marble_bust_01"
    entries = [(p.relative_to(model).as_posix(), p.read_bytes()) for p in sorted(model.rglob("*")) if p.is_file()]
    body = pack(entries)
    for bad in ("../loose.md", "A.md", "a.md", "t/file.txt", "NUL.txt", "sub/.tenon/a.txt", "a.js/data.bin", "other.exe"):
        send(pack([("A.md", b""), ("T/tex.png", b"012"), ("a.js", b""), (bad, b"bug")]), 400)
        assert not dest.exists()
    send(body[:-1], 400)
    # A rejected manifest and a rejected text file both leave a large tail.
    # The HTTP client must receive the error even with a small send buffer.
    tail = b"x" * (5 << 20)
    for data in (pack([("a.bin", tail)])[:-1], pack([("broken.bid", b"\xff"), ("b.bin", tail)])):
        assert send(data, 400)["error"] and not dest.exists()
    send(pack([("a.bin", b"ok"), ("broken.bid", b"\xff")]), 400)
    assert not dest.exists() and not (root / "assets/loose.md").exists()
    assert not list(dest.parent.glob(".tenon-import-*"))
    assert send(body, 200) == {"path": "assets/Collection", "count": len(entries)}
    send(pack([("extra.txt", b"overwrite")]), 400)
    assert not (dest / "extra.txt").exists()
    for path, data in entries:
        assert (dest / path).read_bytes() == data
    name = "assets/Collection/marble_bust_01.gltf"
    graph = api("graph")
    links = {e["to"] for e in graph["edges"] if e["from"] == name}
    assert "assets/Collection/marble_bust_01.bin" in links
    assert any("textures/" in link for link in links)
    assert api("thumbnail?path=" + name, raw=True).startswith(b"\x89PNG")

    sample = dict(path=name, width=640)
    response = api("model", sample)
    assert response["model"]["mesh"]["vertices"] == 9746
    assert response["model"]["triangles"] == 17456
    assert response["image"].startswith("iVBOR")
    lens = dict(pos=[1, 2, 3], target=[0, 0, 0], fov=43)
    shot = api("model", dict(sample, width=320, camera=lens))
    assert shot["model"]["camera"]["eye"] == lens["pos"] and shot["image"] != response["image"]
    tall = api("model", dict(sample, shape="portrait"))["model"]
    assert (tall["width"], tall["height"]) == (480, 640)
    for bad in (dict(shape="3:2"), dict(width=128), dict(path="assets/Atrium.tnm"), dict(time=-1), dict(time=True),
                dict(camera=[]), dict(camera=dict(lens, fov=0)), dict(camera=dict(lens, pos=[1, 2])),
                dict(clip="--output"), dict(path="../outside.glb")):
        api("model", {**sample, **bad}, 400)

    # A mid-body disconnection must never make a partly extracted directory visible.
    sys.path[:0] = [str(ROOT / "editor/publish"), str(ROOT / "editor"), str(ROOT)]
    from ide.folders import upload
    try:
        upload(root, "assets/Incomplete", BytesIO(body[:-16]), len(body))
    except ValueError as error:
        assert "中断" in str(error)
    else:
        raise AssertionError("accepted truncated import")
    assert not (root / "assets/Incomplete").exists() and not list(dest.parent.glob(".tenon-import-*"))


def timeline(request, assets):
    film = assets / "Rehearsal.film.json"
    text = film.read_text()
    scene = "assets/Rehearsal.tnm"
    settings = dict(path=scene, timeline="assets/" + film.name, time=3.55, film=text,
                    text=(assets / "Rehearsal.tnm").read_text(), width=320)
    route = "/editor/api/scene"
    assert request(route, settings)["model"]["camera"]["eye"] == [1.22, 1.87, 3.85]
    draft = json.loads(text)
    draft["look"][0][1][1][2:] = ["bezier", [.25, 0, .8, 1]]
    eased = json.dumps(draft)
    preview = request(route, dict(settings, time=1.35, film=eased))
    assert preview["image"] != request(route, dict(settings, time=1.35))["image"]
    draft["camera"][3][3] = 41
    assert request(route, dict(settings, film=json.dumps(draft)))["model"]["camera"]["fov"] == 41
    assert film.read_text() == text
    for bad in (dict(timeline=scene), dict(timeline="../other.json"), dict(film={}), dict(time=-1), dict(time=True)):
        request(route, {**settings, **bad}, 400)

    movie = dict(target="video", scene=scene, timeline=settings["timeline"], format="mp4", width=320, fps=24,
                 quality="live", backend="cpu", start=3.5, frames=3, shutter=0, spp=1, bounces=2, hud=True,
                 language="zh", audio=True)
    for bad in (dict(scene="../file.tnm"), dict(timeline="game.bid"), dict(audio=1), dict(width=8192),
                dict(frames=True), dict(quality="custom"), dict(start=float("inf")), dict(start=-.1)):
        request("/run", {**movie, **bad}, 400)
    if not (os.environ.get("TENON_FFMPEG") or shutil.which("ffmpeg")):
        return
    film.write_text(eased)
    movie["start"] = 1.35
    for options in (movie, dict(movie, format="webm", quality="photo", hud=False, language="en", shutter=180)):
        job = request("/run", options)["job"]
        for _ in range(240):
            state = request("/state")
            if state["job"]["state"] != "working":
                break
            time.sleep(.1)
        current = state["job"]
        assert current["id"] == job["id"] and current["state"] == "done", current
        assert current["total"] == current["current"] == 3
        path = assets.parent / "build/releases" / job["id"] / ("Rehearsal." + options["format"])
        assert path.stat().st_size > 512 and state["releases"][0]["settings"] == options


def rehearsal(folder):
    root = folder / "Rehearsal"
    subprocess.run([EXE, "init", root, "--template", "motion"], check=True)
    subprocess.run([EXE, "check", root], check=True, timeout=60)
    assets = root / "assets"
    assert (assets / "Courier.glb").read_bytes() == (ROOT / "samples/library/characters/Courier_L2.glb").read_bytes()
    assert (assets / "Courier.tnam").read_bytes() == (ROOT / "templates/motion/Courier.tnam").read_bytes()
    subprocess.run([EXE, "motion", assets / "Courier.glb", "--check", assets / "Courier.tnam"], check=True)
    graph = json.loads((assets / "Courier.tnam").read_bytes())
    with live("editor", root) as request:
        timeline(request, assets)
        steps = [{"dt": 0.1, "set": {"speed": .45}}, {"dt": .09}]
        opts = {"path": "assets/Courier.glb", "width": 320, "motion": json.dumps({"graph": graph, "steps": steps})}
        shot = request("/editor/api/model", opts)
        assert shot["motion"]["state"] == "Walk" and shot["motion"]["weight"] == .5
        layer = shot["motion"]["layers"][0]
        assert layer["state"] == "Rest" and layer["amount"] == 0
        assert "ClavicleL" in shot["model"]["mesh"]["bones"]
        for bad in (dict(motion=4), dict(clip="Idle"), dict(motion="{}")):
            request("/editor/api/model", {**opts, **bad}, 400)



def paged(api, root):
    """Bind the part selection to its exact input bytes. Collisions keep both files intact."""
    name = "assets/Collection/marble_bust_01.gltf"
    job = {"path":name, "part":0, "output":"assets/Bust.tvg"}
    meta = api("cluster", {"path":name})
    assert meta["canBake"] and meta["parts"][0]["triangles"] == 17456
    job["revision"] = meta["revision"]
    geometry = root / "assets/Collection/marble_bust_01.bin"
    raw = geometry.read_bytes()
    geometry.write_bytes(raw + b"!")
    api("cluster", job, 409)
    geometry.write_bytes(raw)
    for change in ({"part":-1}, {"part":False}, {"part":1}, {"output":"Bust.tvg"},
                   {"output":"assets/../Else.tvg"}, {"output":"assets/Else.glb"}):
        api("cluster", {**job, **change}, 400)
    assert not (root / job["output"]).exists()
    result = api("cluster", job)
    before = (root / job["output"]).read_bytes()
    assert result["size"] == len(before) == 2143909 and before[:4] == b"TVG1"
    for path in ("assets/Bust.tvg", "assets/bust.tvg"):
        api("cluster", {**job, "output":path}, 400)
    assert (root / job["output"]).read_bytes() == before and geometry.read_bytes() == raw
    assert not list((root / "assets").glob(".tenon-ide-*"))


def ide_assets(folder):
    rehearsal(folder)
    root = folder / "Garden"
    subprocess.run([EXE, "init", root, "--template", "meridian"], check=True)
    with live("editor", root) as request:
        def api(name, *args, **kwargs):
            return request("/editor/api/" + name, *args, **kwargs)
        folders(api, root)
        paged(api, root)


if __name__ == "__main__":
    check({"ide_assets": ide_assets})
