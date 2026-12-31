"""Preview an unsaved program outside the project, using the game's particle solver."""
from contextlib import suppress
import base64
import gzip
import json
from pathlib import Path
import re
import tempfile

from workspace import engine
from .files import encode


def number(value, limit):
    if type(value) not in (float, int) or not -limit <= value <= limit:
        raise ValueError("无效的粒子视口参数")
    return float(value)


def point(row):
    if not isinstance(row, list) or len(row) != 3:
        raise ValueError("无效的粒子相机坐标")
    return ",".join(format(number(x, 1e5), ".12g") for x in row)


def trace(app, folder, job, text):
    """The draft is an isolated scene. No user-authored script is evaluated."""
    at = number(job.get("time"), 60)
    if at < 0:
        raise ValueError("请指定非负秒数")
    camera = job["camera"]
    if not isinstance(camera, dict):
        raise ValueError("缺少粒子相机")
    eye = point(camera.get("eye"))
    target = point(camera.get("target"))
    doc = json.loads(text)
    if not isinstance(doc, dict):
        raise ValueError("需要粒子系统对象")
    floor = number(doc.get("floor", -1e6), 1e6)
    surface = "" if floor < -10000 else (
        f"entity Ground {{ type=plane; pos=0,{floor},0; size=200,1,200; "
        "color=0.073,0.087,0.108; roughness=0.54; metallic=0.14; }")
    scene = folder / "Preview.tnm"
    scene.write_text(f"""level Preview {{
    entity Camera {{ type=camera; pos={eye}; target={target}; fov=34; bloom=0.18; }}
    entity Sky {{ type=sky; zenith=0.015,0.023,0.042; horizon=0.057,0.068,0.094; ground=0.023,0.028,0.046; }}
    entity Key {{ type=sun; direction=0.5,-1,0.48; intensity=1.25; color=0.73,0.84,1; angle=5; }}
    {surface}
    entity Effect {{ type=effect; src="Draft.tnfx"; }}
}}""", encoding="utf-8")
    dest = folder / "Draft.png"
    engine(app, "render", "--headless", "--backend", "cpu", "--scene", scene,
           "--quality", "photo", "--width", "640", "--height", "360",
           "--time", str(at), "--spp", "2", "-o", dest)
    return {"image": base64.b64encode(dest.read_bytes()).decode("ascii")}


def preview(project, data):
    body = encode(data.get("text"))
    if len(body) > 1 << 20:
        raise ValueError("粒子资源最多 1 MiB")
    with tempfile.TemporaryDirectory(prefix="tenon-effect-") as directory:
        folder = Path(directory)
        source = folder / "Draft.tnfx"
        source.write_bytes(body)
        if "camera" in data:
            return trace(project.app, folder, data, body)
        count = data.get("frames", 97)
        if type(count) is not int or not 1 <= count <= 181:
            raise ValueError("需采集 1 至 181 帧")
        args = []
        name = data.get("fire")
        if name is not None:
            if not isinstance(name, str) or not 1 <= len(name.encode()) <= 128 or "\0" in name:
                raise ValueError("无效的手动发射器")
            args = ["--fire", name]
        return engine(project.app, "effects", source, "--frames", str(count), "--json", *args)


def respond(handler, project, data, lock, compute=preview):
    with lock:
        result = compute(project, data)
    if not isinstance(result, bytes) or len(result) < 16384:
        return handler.reply(result)
    offered = handler.headers.get("Accept-Encoding", "").lower().split(",")
    if not any(re.fullmatch(r"\s*gzip\s*", x) for x in offered):
        return handler.reply(result)
    compressed = gzip.compress(result, compresslevel=1)
    with suppress(BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        handler.send_response(200)
        handler.send_header("Content-Type", "application/json")
        handler.send_header("Content-Encoding", "gzip")
        handler.send_header("Vary", "Accept-Encoding")
        handler.send_header("Content-Length", str(len(compressed)))
        handler.end_headers()
        handler.wfile.write(compressed)
