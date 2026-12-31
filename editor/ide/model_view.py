"""Render a saved glTF model or a draft animation pose without running game code."""
import json
import math
from pathlib import Path
import tempfile

from workspace import engine
from .files import locate


def model(project, data, block):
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
        if "matchSources" in data:
            sources = data["matchSources"]
            if (motion is None or "poseSource" in data or not isinstance(sources, list) or
                    not 1 <= len(sources) <= 15):
                raise ValueError("跨模型匹配需要 1 至 15 个源角色和动作姿势")
            for item in sources:
                actor = locate(project.root, item)
                if actor.suffix.lower() not in (".glb", ".gltf"):
                    raise ValueError("动作库需要 glTF 2.0 源模型")
                args += ["--match-source", actor]
        if "poseSource" in data:
            source = locate(project.root, data["poseSource"])
            if motion is None or source.suffix.lower() not in (".glb", ".gltf"):
                raise ValueError("骨架重定向需要源模型和控制姿势")
            args += ["--pose-source", source]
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
