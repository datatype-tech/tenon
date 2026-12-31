"""Run the local SDK on a scene draft. Supply the same graphics profile that the player reads."""
import base64
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import time

from jobs import Busy
from library.document import Document
from . import native_sequence as sequence
from .native_snapshot import snapshot
from . import ngx_diagnostics as ngx
from .files import encode
from .render_worker import RenderWorker
from .scene import adjust_camera, draft


def execute(app, folder, args, stop):
    if stop.is_set():
        return -1, ""
    with subprocess.Popen([app, *args], cwd=folder, stdin=subprocess.DEVNULL,
                          env=dict(os.environ, TENON_NGX_TRACE="1"), stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT) as process:
        try:
            deadline = time.monotonic() + 240
            while not stop.is_set():
                try:
                    out, _ = process.communicate(timeout=.25)
                    return process.returncode, out.decode("utf-8", "replace").strip()
                except subprocess.TimeoutExpired:
                    if time.monotonic() >= deadline:
                        raise ValueError("本机渲染超过四分钟，请减小尺寸或帧数")
            return -1, ""
        finally:
            if process.poll() is None:
                process.kill()
                process.communicate()


def options(data):
    kind = data.get("backend")
    if kind not in ("cpu", "compute", "vulkan", "dlss"):
        raise ValueError("请选择本机渲染后端")
    window, frames = data.get("window", False), data.get("frames", 3)
    device = data.get("device", -1)
    if type(window) is not bool or (window and kind == "cpu"):
        raise ValueError("窗口测试需要 Vulkan 后端")
    if type(frames) is not int or frames not in (1, 2, 3, 4, 5, 6, 8, 14, 30, 60, 120):
        raise ValueError("帧数不在预览范围内")
    if type(device) is not int or not -1 <= device <= 255 or (kind == "cpu" and device >= 0):
        raise ValueError("设备编号无效")
    orbit, quality = data.get("orbit", False), data.get("quality", "live")
    if type(orbit) is not bool or quality not in ("live", "clean", "photo"):
        raise ValueError("无效的采样或相机测试设置")
    args = ["--backend", "nvidia" if kind == "dlss" else kind]
    if device >= 0:
        args.extend(["--device", str(device)])
    scale = data.get("referenceScale", 1)
    if "referenceScale" in data:
        if (type(scale) is not int or not 1 <= scale <= 6 or window or kind == "dlss"
                or data.get("action") != "render" or data.get("review") is not True
                or data.get("reviewGenerated") or frames < 2):
            raise ValueError("实渲基准需要离屏采样，时间倍率应为 1 至 6")
        frames = 1+(frames-1)*scale
        if frames > sequence.MAX_FRAMES:
            raise ValueError("完整基准最多 16 帧，请减少真实帧数或时间倍率")
        args.extend(["--fps", str(30*scale)])
    if orbit:
        args.extend(["--orbit", str(1.5/scale)])
    if quality == "photo":
        args.extend(["--quality", "photo", "--spp", "4", "--bounces", "3"])
    else:
        args.extend(["--quality", "live", "--bounces", "1"])
        if quality == "clean":
            args.append("--denoise")
    args.extend(["--dlss", "on" if kind == "dlss" else "off"])
    if window:
        args.extend(["--window", "--present", "vulkan"])
    else:
        args.extend(["--headless", "--frame-generation", "off", "--reflex", "off"])
    return args, frames


def evidence(path, kind, frames):
    trace = json.loads(path.read_bytes())
    rows = [e["args"] for e in trace["traceEvents"] if e.get("cat") == "tenon" and e["name"] == "trace"]
    if [r["frame"] for r in rows] != list(range(frames)):
        raise ValueError("渲染未完成，帧记录不连续")
    inputs = [f'{r["filmWidth"]}x{r["filmHeight"]}' for r in rows]
    if kind != "dlss" and any(r["backend"] != kind for r in rows):
        raise ValueError("实际渲染后端不匹配")
    return trace, rows[0]["backend"], inputs


def render(project, data, folder, stop):
    args, frames = options(data)
    if data.get("swatch") or "film" in data or "changes" in data:
        raise ValueError("请使用关卡草稿")
    view, source = draft(project, data, native=True)
    if "camera" in data:
        doc = Document(project.app, view.level, source.decode())
        source = adjust_camera(view, source, data, doc)
    profile = encode(data.get("graphics"))
    if len(profile) > 8192:
        raise ValueError("画质设置不得超过 8 KiB")
    revision = snapshot(project.root, data, source)
    if revision and data["series"] not in ("new", revision["id"]):
        return {"status": "changed"}
    path, settings = folder / "level.tnm", folder / "display.json"
    image, trace = folder / "preview.png", folder / "trace.json"
    path.write_bytes(source)
    settings.write_bytes(profile)
    kind = data["backend"]
    cmd = ["render", "--graphics", settings, "--scene", view.level, "--draft", path,
           *view.size, *args]
    probe = data["action"] == "probe"
    if probe and kind != "dlss":
        raise ValueError("启动检查仅适用于 DLSS")
    cmd += ["--dlss-info"] if probe else ["--frames", str(frames), "--profile", "--trace", trace, "-o", image]
    size = tuple(map(int, view.size[1::2]))
    stride = sequence.plan(data, frames, size, folder, cmd)
    ticket = None
    if kind in ("compute", "vulkan") and not data.get("window") and os.name == "posix":
        with project.lock:
            if project.renderer is None:
                project.renderer = RenderWorker()
        ticket = project.renderer.draw(project.app, folder, cmd, stop)
    code, log, reused = ticket if ticket is not None else (*execute(project.app, folder, cmd, stop), False)
    if stop.is_set():
        return {"status": "cancelled"}
    capabilities = ngx.capabilities(log) if kind == "dlss" else {}
    if code == 77:
        return {"status": "unavailable", "log": log[-1800:], "capabilities": capabilities}
    if code or "VUID-" in log or "Validation Error" in log:
        raise ValueError(log[-1800:] or "本机渲染中止")
    if kind == "dlss":
        output = "x".join(map(str, view.size[1::2]))
        parameters = json.loads(profile), data.get("window", False), output
        if probe:
            return {"status": "ready", "capabilities": capabilities,
                    "log": log[-3000:], "session": ngx.startup(log, *parameters)}
    if revision and snapshot(project.root, data, source) != revision:
        return {"status": "changed"}
    raw = sequence.read_png(image, size)
    width, height = size
    record, backend, inputs = evidence(trace, kind, frames)
    session = ngx.evaluations(log, *parameters, inputs) if kind == "dlss" else None
    generated = session["generatedByFrame"] if data.get("reviewGenerated") else None
    review = sequence.collect(folder, stride, frames, size, raw, generated, log)
    return {"status": "complete", "snapshot": revision, "pipelinesReused": reused, "image": base64.b64encode(raw).decode(), "trace": record,
            "session": session, "capabilities": capabilities, "review": review, "samplingHz": 30*data.get("referenceScale", 1),
            "log": log[-24000:], "inputs": inputs, "backend": backend, "width": width, "height": height}


def request(project, data, gate):
    action = data.get("action")
    if action == "devices":
        with gate:
            code, log = execute(project.app, project.root, ["--list-devices"], threading.Event())
        if code:
            raise ValueError(log[-800:] or "设备枚举失败")
        return ngx.inventory(log)
    token = data.get("token")
    if action not in ("render", "probe", "cancel") or not isinstance(token, str) or not re.fullmatch(
            r"[a-zA-Z0-9-]{12,64}", token):
        raise ValueError("无效的本机渲染请求")
    with project.lock:
        if action == "cancel":
            stop = project.renders.get(token)
            if stop:
                stop.set()
            return {"cancelled": bool(stop)}
        if token in project.renders:
            raise Busy("此预览正在渲染")
        stop = project.renders[token] = threading.Event()
    try:
        with gate, tempfile.TemporaryDirectory(prefix="tenon-native-") as work:
            return render(project, data, Path(work), stop)
    finally:
        with project.lock:
            project.renders.pop(token, None)
