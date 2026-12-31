"""Keep a bounded set of rendered frames for temporal comparisons."""
import base64
import json
import re
import struct
from zlib import crc32

MAX_PIXELS = 8 * 1024 * 1024
MAX_FRAMES = 16


def plan(data, count, size, folder, args):
    """Preserve the draw count. The initial reset frame has no interpolation slots."""
    enabled = data.get("review", False)
    if type(enabled) is not bool or enabled and (data["action"] != "render" or count == 1):
        raise ValueError("逐帧检查需要渲染至少两帧")
    capture = data.get("reviewGenerated", False)
    if type(capture) is not bool or capture and (
            not enabled or not data.get("window") or data.get("backend") != "dlss"):
        raise ValueError("采集插帧需要开启 DLSS、本机窗口和逐帧检查")
    if not enabled:
        return None
    width, height = size
    capacity = min(count, MAX_FRAMES, MAX_PIXELS // (width * height))
    if "referenceScale" in data and count > capacity:
        raise ValueError("实渲基准需要保留完整帧序列，请减小输出尺寸或帧数")
    if capture:
        profile = json.loads(data["graphics"])
        factor = profile.get("frame_generation") if isinstance(profile, dict) else None
        if factor == "auto":
            factor = 6
        if type(factor) is not int or not 2 <= factor <= 6:
            raise ValueError("请先在画质设置中启用帧生成")
        images = min(MAX_FRAMES * 2, MAX_PIXELS * 2 // (width * height))
        capacity = min(capacity, 1 + (images - 1) // factor)
        args.extend(["--sequence-generated", "on"])
    if capacity < 2:
        raise ValueError("预览尺寸超出逐帧检查预算")
    stride = 1 + (count - 2) // (capacity - 1)
    args.extend(["--sequence", folder / "frames", "--sequence-stride", str(stride)])
    return stride


def read_png(path, size):
    """Reject partial files, invalid chunk boundaries and stale output sizes."""
    limit = size[0] * size[1] * 5 + 65536
    with path.open("rb") as src:
        raw = src.read(limit + 1)
    error = "逐帧预览 PNG 不完整或尺寸不符"
    if len(raw) > limit or len(raw) < 57 or raw[:16] != b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR":
        raise ValueError(error)
    if struct.unpack_from(">II", raw, 16) != size:
        raise ValueError(error)
    offset, pixels = 8, False
    while offset + 12 <= len(raw):
        length, = struct.unpack_from(">I", raw, offset)
        kind = raw[offset + 4:offset + 8]
        end = offset + length + 8
        if end + 4 > len(raw) or crc32(memoryview(raw)[offset + 4:end]) != struct.unpack_from(">I", raw, end)[0]:
            raise ValueError(error)
        pixels |= kind == b"IDAT" and length > 0
        offset = end + 4
        if kind == b"IEND":
            if length == 0 and pixels and offset == len(raw):
                return raw
            break
    raise ValueError(error)


def collect(folder, stride, count, size, final, generated=None, log=""):
    """Map slots before their following rendered frame and match each filename to a trace record."""
    if stride is None:
        return None
    indices = [*range(0, count - 1, stride), count - 1]
    if generated is not None and (len(generated) != count or generated[0] or
                                  any(type(n) is not int or not 0 <= n <= 5 for n in generated)):
        raise ValueError("插帧采集记录无效")
    frames, paths, expected = [], [], []
    directory = folder / "frames"
    for index in indices:
        name = f"frame_{index:06}"
        slots = generated[index] if generated is not None else 0
        for slot in range(1, slots + 1):
            paths.append(directory / f"{name}.g{slot}.png")
            frames.append({"index": index, "slot": slot, "slots": slots})
            expected.append((index + 1, slot))
        paths.append(directory / (name + ".png"))
        frames.append({"index": index})
    records = re.findall(r"Tenon NGX: archived serial=(\d+) slot=(\d+)\b", log)
    if expected != [(int(i), int(n)) for i, n in records]:
        raise ValueError("插帧图像编号与驱动求值顺序不一致")
    scale = 2 if generated is not None else 1
    if len(paths) > scale * MAX_FRAMES or len(paths) * size[0] * size[1] > scale * MAX_PIXELS:
        raise ValueError("插帧数量超出检查预算")
    if not directory.is_dir() or sorted(directory.iterdir()) != paths:
        raise ValueError("逐帧预览文件与采样计划不一致")
    for frame, path in zip(frames, paths):
        raw = read_png(path, size)
        if frame is not frames[-1]:
            frame["image"] = base64.b64encode(raw).decode()
        elif raw != final:
            raise ValueError("逐帧预览与最终输出不一致")
    return {"stride": stride, "frames": frames, "interpolation": generated is not None}
