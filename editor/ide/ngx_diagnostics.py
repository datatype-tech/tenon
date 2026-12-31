"""Match the local render request with the device session, real frames and Vulkan presentation."""
import re

from qualification.ngx_status import capabilities


DEVICE = re.compile(r"^\[(\d+)\] (.+?) \| vendor (0x[0-9a-fA-F]+) \| ([^|]+?) \|", re.M)
SIZE = r"([1-9]\d{0,4}x[1-9]\d{0,4})"


def inventory(log):
    """Listing a readable file is not a successful NGX startup."""
    devices = [dict(id=int(k), name=name, software=kind == "software", vendor=vendor.lower(),
                    nvidia=int(vendor, 16) == 0x10DE and kind != "software")
               for k, name, vendor, kind in DEVICE.findall(log)]
    provider = "linked" if "NGX compiled" in log else "module" if "NGX module detected" in log else ""
    return {"devices": devices, "ngx": bool(provider), "provider": provider, "log": log}


def pair(value):
    return tuple(map(int, value.split("x")))


def within(value, lower, upper):
    return all(a <= n <= b for a, n, b in zip(pair(lower), pair(value), pair(upper)))


def session(log, profile, window, output):
    """Check the preset, RR, dimensions and optional dynamic interval against device creation."""
    mode = profile.get("dlss_mode", "quality")
    rr = profile.get("ray_reconstruction", False)
    generation = profile.get("frame_generation", 0) if window else 0
    goal = profile.get("dlss_target", 0) if mode != "dlaa" else 0
    pattern = rf"Tenon NGX: (DLSS|DLAA)( \+ RR)? {SIZE} -> {SIZE} mode=([\w-]+)\b"
    rows = re.findall(pattern, log)
    if len(rows) != 1:
        raise ValueError("未能确认唯一的 NGX 会话")
    label, reconstruction, size, actual, preset = rows[0]
    if (label, bool(reconstruction), actual, preset) != ("DLAA" if mode == "dlaa" else "DLSS", rr, output, mode):
        raise ValueError("NGX 实际档位、光线重建或输出尺寸与请求不符")
    if not within(size, "1x1", output) or (mode == "dlaa" and size != output):
        raise ValueError("NGX 输入尺寸无效")
    minimum = size
    ranges = re.findall(rf"Tenon NGX: input range {SIZE}\.\.{SIZE} target=(\d+)\b", log)
    if goal:
        if len(ranges) != 1 or ranges[0][1:] != (size, str(goal)):
            raise ValueError("未能确认动态分辨率目标")
        minimum = ranges[0][0]
        if not within(minimum, "1x1", size):
            raise ValueError("NGX 动态输入范围无效")
    elif ranges:
        raise ValueError("固定分辨率下出现意外的动态范围")
    return dict(mode=mode, input=size, output=output, minimum=minimum, target=goal,
                rr=rr, generation=generation)


def startup(log, profile, window, output):
    """Verify a probe independently of the execution counters used for real renders."""
    info = session(log, profile, window, output)
    pattern = rf"Tenon \| NGX startup OK \| ([\w-]+) \| RR (on|off) \| FG (\w+) \| {SIZE} -> {SIZE}\b"
    expect = info["mode"], "on" if info["rr"] else "off", str(info["generation"]), info["input"], output
    if re.findall(pattern, log) != [expect] or "Tenon NGX: evaluated" in log:
        raise ValueError("NGX 启动记录与设备会话不一致")
    return info


def presentation(log, profile, info, resets):
    """Match the interleaving of generated and real frames. Report marker counts separately."""
    frames = len(resets)
    presents = re.findall(r"Tenon Vulkan swapchain: presented (\w+)", log)
    draws = re.findall(r"Tenon NGX: generated=(\d+) reset=([01])\b", log)
    counts = [int(n) for n, _ in draws]
    if any(n > 5 or (reset == "1" and n) for n, (_, reset) in zip(counts, draws)):
        raise ValueError("帧生成计数或重置记录无效")
    generation = info["generation"]
    if generation == "auto":
        factors = [int(n) for n in re.findall(r"Tenon NGX: adaptive factor=(\d+) hz=\d+", log)]
        if len(factors) != frames or any(not 1 <= n <= 6 for n in factors):
            raise ValueError("自适应帧生成倍率记录不完整")
    else:
        factors = [generation or 1] * frames
    if len(counts) != sum(f > 1 for f in factors):
        raise ValueError("帧生成求值记录不完整")
    expected, by_frame = [], []
    i = 0
    previous = 1
    for factor, reset in zip(factors, resets):
        n = 0
        if factor > 1:
            n = counts[i]
            if (previous == 1 or reset == "1") and draws[i][1] != "1":
                raise ValueError("缺少帧生成历史重置")
            if n >= factor or (draws[i][1] == "0" and n != factor - 1):
                raise ValueError("帧生成数量与当前倍率不一致")
            expected.extend(["intermediate"] * n)
            i += 1
        by_frame.append(n)
        expected.append("real")
        previous = factor
    if presents != expected:
        raise ValueError("交换链呈现顺序与重建记录不符")
    markers = re.findall(r"Tenon NV latency: presented frame=(\d+)", log)
    reflex = profile.get("reflex", "auto")
    if markers or reflex in ("on", "boost"):
        if list(map(int, markers)) != list(range(1, frames + 1)):
            raise ValueError("Reflex 帧标记记录不完整")
    if reflex in ("on", "boost") and f"NV low latency {reflex}" not in log:
        raise ValueError("Reflex 模式与请求不一致")
    info.update(presented=len(presents), generated=sum(counts), generatedByFrame=by_frame, markers=len(markers))


def evaluations(log, profile, window, output, inputs):
    """A ready session is not evidence of an evaluated frame. Cross-check every engine trace row."""
    info = session(log, profile, window, output)
    frames = re.findall(rf"Tenon NGX: evaluated {SIZE} -> {SIZE} reset=([01])\b", log)
    if not frames or [x for x, _, _ in frames] != inputs or frames[0][2] != "1":
        raise ValueError("未能逐帧确认 NGX 重建或初始重置")
    for size, target, _ in frames:
        if target != output or not within(size, info["minimum"], info["input"]):
            raise ValueError("逐帧 NGX 输入或输出尺寸与启动范围不符")
    info.update(evaluated=len(frames), resets=sum(int(r) for _, _, r in frames),
                smallest=min(inputs, key=pair), largest=max(inputs, key=pair))
    if window:
        presentation(log, profile, info, [r for _, _, r in frames])
    return info
