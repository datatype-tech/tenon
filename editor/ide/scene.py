"""Ray-traced editing. Export only the engine's snapshot, colour image and pick IDs."""
import base64
import json
import math
import os
from pathlib import Path
import re
import tempfile
import zlib

from workspace import Draft, engine
from library.document import Document, FILES, local, splice
from .files import encode, locate


def block(report, key):
    pos = report.find(b'id="' + key + b'"')
    if pos < 0:
        raise ValueError("缺少场景预览信息")
    start = report.index(b">", pos)
    end = report.index(b"</script>", start)
    return report[pos:start], report[start + 1:end]


def picture(report):
    model = json.loads(block(report, b"snapshot")[1])
    header, layer = block(report, b"layers")
    dims = re.search(rb'data-w="(\d+)" data-h="(\d+)"', header)
    if not dims:
        raise ValueError("缺少像素尺寸")
    width, height = map(int, dims.groups())
    raw = zlib.decompress(base64.b64decode(layer))
    if len(raw) != width * height * 20:
        raise ValueError("拾取图损坏")
    objects = bytearray(width * height * 4)
    for channel in range(4):
        objects[channel::4] = raw[channel::20]
    return {"model": model, "image": block(report, b"beauty")[1].decode("ascii"),
            "ids": base64.b64encode(zlib.compress(objects, 3)).decode("ascii"),
            "cols": width, "rows": height}


def draft(project, data):
    level = locate(project.root, data.get("path"))
    if data.get("swatch") is True and level.name.endswith(".material.json"):
        level = level.with_name("TenonFinish.tnm")
    if level.suffix != ".tnm":
        raise ValueError("请选择 TML 场景")
    width = data.get("width", 1280)
    if type(width) is not int or (width not in (640, 960, 1280, 1600, 1920) and
                                  not (width == 320 and "film" in data) and
                                  not (width == 224 and data.get("swatch") is True)):
        raise ValueError("不支持的视口尺寸")
    return Draft(project.app, level, width, width * 9 // 16), encode(data.get("text"))


def scene(project, data):
    view, source = draft(project, data)
    if "changes" in data:
        source = view.apply(source, data["changes"])
    text = source.decode()
    doc = Document(project.app, view.level, text)
    if data.get("outline") is True:
        return {"text": text, "nodes": list(doc.nodes.values())}
    if "camera" in data:
        camera = data["camera"]
        if not isinstance(camera, dict) or set(camera) - {"pos", "target", "fov", "aperture", "focus"}:
            raise ValueError("相机参数不正确")
        lens = next((n for n in doc.nodes.values() if n["values"].get("type") == "camera"), None)
        if not lens:
            raise ValueError("当前场景没有可调整的相机")
        source = view.apply(source, [{"op": "set", "entity": lens["name"], "fields": camera}])
    if data.get("swatch") is True:
        image = view.preview(source, data.get("photo") is True, image_only=True)
        return {"image": base64.b64encode(image).decode("ascii"), "model": {"backend": "CPU"}}
    timeline = None
    if "film" in data:
        path = locate(project.root, data.get("timeline"))
        seconds = data.get("time", 0)
        if path.suffix != ".json" or not path.is_relative_to(project.root / "assets"):
            raise ValueError("时间轴须为 assets 下的 JSON")
        if type(seconds) not in (float, int) or not 0 <= seconds <= 86400:
            raise ValueError("无效的时间轴位置")
        timeline = path, encode(data["film"]), seconds
    render = picture(view.preview(source, data.get("photo") is True, timeline))
    return {**render, "text": text, "nodes": list(doc.nodes.values()), "prefabs": view.library.catalog(text.encode())}


def publish(project, data):
    view, source = draft(project, data)
    view.library.publish(view.library.document(source), [data.get("prefab")])
    return view.library.catalog(source)


def model(project, data):
    path = locate(project.root, data.get("path"))
    if path.suffix.lower() not in (".glb", ".gltf"):
        raise ValueError("请选择 glTF 2.0 模型")
    width, clip, time = data.get("width", 960), data.get("clip", ""), data.get("time", 0)
    if type(width) is not int or width not in (320, 640, 960, 1280, 1600, 1920):
        raise ValueError("不支持的模型预览尺寸")
    shape = data.get("shape", "wide")
    if shape not in ("wide", "square", "portrait"):
        raise ValueError("不支持的模型画幅")
    height = width * 9 // 16 if shape == "wide" else width if shape == "portrait" else width * 3 // 4
    if shape != "wide":
        width = width * 3 // 4
    if not isinstance(clip, str) or len(clip) > 256 or "\0" in clip or clip.startswith("-"):
        raise ValueError("无效的动画片段")
    if type(time) not in (float, int) or not 0 <= time <= 86400:
        raise ValueError("无效的动画时间")
    with tempfile.TemporaryDirectory(prefix="tenon-model-") as folder:
        out = Path(folder)
        args = ["--clip", clip or "bind", "--time", str(time), "--once"]
        motion = data.get("motion")
        if motion is not None:
            if not isinstance(motion, str) or len(motion.encode("utf-8")) > 2*1024*1024 or clip or time:
                raise ValueError("动画图输入无效")
            probe = out / "pose.json"
            probe.write_text(motion, encoding="utf-8")
            args = ["--motion-pose", probe]
        camera = data.get("camera")
        if camera is not None:
            def vector(v):
                return isinstance(v, list) and len(v) == 3 and all(
                    type(x) in (float, int) and -1e8 <= x <= 1e8 for x in v)
            if not isinstance(camera, dict) or not all(vector(camera.get(k)) for k in ("pos", "target")):
                raise ValueError("无效的模型相机位置")
            fov = camera.get("fov")
            if type(fov) not in (float, int) or not 1 <= fov <= 175:
                raise ValueError("无效的模型相机视角")
            duration = max(1, math.ceil(time))
            key = [camera["pos"], camera["target"], fov, 1, 0, True]
            lens = dict(version=1, duration=duration, fade=0, bars=False,
                        camera=[[0, *key], [duration, *key]])
            target = out / "lens.json"
            target.write_text(json.dumps(lens))
            args += ["--timeline", target]
        report = out / "frame.html"
        output = engine(project.app, "render", "--scene", path, "--headless", "--backend", "cpu", "--quality", "live",
                        "--tone", "filmic", "--width", str(width), "--height", str(height),
                        *args, "--inspect", report, "-o", out / "frame.png")
        state = {}
        if motion is not None:
            prefix = b"Tenon pose | "
            raw = next((line[len(prefix):] for line in output.splitlines() if line.startswith(prefix)), None)
            if not raw:
                raise ValueError("引擎未输出动画状态")
            state["motion"] = json.loads(raw)
        result = report.read_bytes()
        return {**state, "model": json.loads(block(result, b"snapshot")[1]),
                "image": block(result, b"beauty")[1].decode("ascii")}


def thumbnail(project, name, full=False):
    path = locate(project.root, name)
    if path.suffix.lower() not in (".tnm", ".glb", ".gltf"):
        raise ValueError("不支持渲染该格式")
    with tempfile.TemporaryDirectory(prefix="tenon-thumbnail-") as folder:
        out = Path(folder) / "model.png"
        width, height = (1280, 960) if full else (288, 192)
        engine(project.app, "render", "--scene", path, "--backend", "cpu", "--quality", "live", "--tone", "filmic",
               "--headless", "--width", str(width), "--height", str(height), "-o", out)
        return out.read_bytes()


def copy_level(project, old, new):
    from .files import read
    text = read(old).decode("utf8")
    doc = Document(project.app, old, text)
    start = doc.nodes["Game"]["identifier"]
    if text[start:start + len(old.stem)] != old.stem:
        raise ValueError("无法定位场景声明")
    edits = [(start, start + len(old.stem), new.stem)]
    assets = project.root / "assets"
    if new.parent != old.parent:
        if assets not in old.parents or assets not in new.parents:
            raise ValueError("跨目录复制场景时需要在 assets 内操作")
        for node in doc.nodes.values():
            for field in FILES.intersection(node["values"]):
                value = node["values"][field]
                if not isinstance(value, str) or not value or value.startswith("builtin:"):
                    continue
                target = local(assets, old.parent, value)
                raw = json.dumps(os.path.relpath(target, new.parent), ensure_ascii=False)
                edits.append((*node["spans"][field], raw))
    result = splice(text, edits)
    Document(project.app, new, result)
    return result
