"""Probes invoke real players and check the outputs before issuing a verdict."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import zlib
import wave


def test(key, result, detail, **metrics):
    return {"id": key, "status": result, "detail": detail[:512], "metrics": metrics}


def run(command, folder, extra=None):
    env = dict(os.environ, **(extra or {}))
    env.pop("TENON_TEST_GUIDES", None)
    try:
        p = subprocess.run(command, cwd=folder, env=env, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, timeout=240)
        return p.returncode, p.stdout.decode("utf-8", "replace").strip()
    except subprocess.TimeoutExpired:
        return 1, "Timed out after 240 s"


def capture(path, size):
    """Accept only bounded regular screenshots at the negotiated output size."""
    limit = size[0] * size[1] * 5 + 65536
    if path.is_symlink() or not path.is_file() or path.stat().st_size > limit:
        raise ValueError("Invalid or oversized screenshot")
    with path.open("rb") as source:
        return png_digest(source.read(limit + 1), size)


def png_digest(data, size, *, require_signal=True):
    """Check a Tenon RGB/RGBA8 PNG, including scanline boundaries and the exact compressed stream."""
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or not 57 <= len(data) <= size[0] * size[1] * 5 + 65536:
        raise ValueError("Missing or oversized PNG")
    pos, parts, done = 8, [], False
    while pos + 12 <= len(data):
        length, key = struct.unpack_from(">I4s", data, pos)
        end = pos + 8 + length
        if (end + 4 > len(data) or
                zlib.crc32(memoryview(data)[pos+4:end]) != int.from_bytes(data[end:end+4], "big")):
            raise ValueError("Invalid PNG chunk")
        if pos == 8:
            if (key != b"IHDR" or length != 13 or struct.unpack_from(">II", data, pos+8) != size
                    or data[24] != 8 or data[25] not in (2, 6) or any(data[26:29])):
                raise ValueError("Unexpected PNG dimensions or encoding")
        elif key == b"IDAT":
            parts.append(memoryview(data)[pos+8:end])
        elif key == b"IEND" and length == 0:
            done = True
        else:
            raise ValueError("Unexpected PNG chunk")
        pos = end + 4
        if done:
            break
    stride = 1 + (3 if data[25] == 2 else 4) * size[0]
    decoder = zlib.decompressobj()
    pixels = decoder.decompress(b"".join(parts), stride * size[1] + 1)
    if (not done or pos != len(data) or not decoder.eof or decoder.unused_data or
            len(pixels) != stride * size[1] or max(pixels[::stride]) > 4 or
            (require_signal and not any(any(pixels[i+1:i+stride]) for i in range(0, len(pixels), stride)))):
        raise ValueError("Incomplete image")
    return sha256(data).hexdigest()


def full(engine, device, evidence=None, requested=(), frame_evidence=False):
    with TemporaryDirectory(prefix="tenon-gpu-") as folder:
        code, info = run([engine, "--list-devices"], folder)
        if code:
            return [test("devices", "fail", info[-480:])]
        listed = [line for line in info.splitlines() if line.startswith("[")]
        results = [test("devices", "pass", " · ".join(listed) or "CPU only")]
        code, log = run([engine, "verify", "--backend", "cpu"], folder)
        ok = not code and "Tenon verify PASS" in log
        results.append(test("cpu", "pass" if ok else "fail", log[-480:]))
        selected = ["--device", str(device)] if device is not None else []
        args = ["--backend", "vulkan", "--vendor", "nvidia", "--require-gpu", *selected]
        code, log = run([engine, "verify", *args], folder)
        if code == 77:
            results.append(test("rtx", "blocked", "No compatible NVIDIA Vulkan KHR adapter"))
        elif code or not all(x in log for x in ("physical GPU", "NVIDIA", "Tenon verify | Vulkan RT", "Tenon verify PASS")):
            results.append(test("rtx", "fail", log[-480:]))
        else:
            results.append(test("rtx", "pass", log[log.index("Tenon verify |"):]))
        from ngx_checks import collect
        reason = ""
        if "NGX compiled" not in info and "NGX module detected" not in info:
            reason = "No linked or local NVIDIA NGX provider"
        elif results[-1]["status"] != "pass":
            reason = "NVIDIA KHR hardware probe did not pass"
        results.extend(collect(engine, args, folder, requested, reason, evidence, frame_evidence))
        return results


def physical_windows():
    if sys.platform != "win32":
        return False
    import ctypes
    return not hasattr(ctypes.windll.ntdll, "wine_get_version")


def desktop(path, wine=None, evidence=None, hd=False, neutral=False):
    windows = path.suffix.lower() == ".exe"
    native = physical_windows() if windows else sys.platform == "linux"
    if wine:
        native = False
    tag = ("windows" if windows else "linux") if native else "emulated"
    with TemporaryDirectory(prefix="tenon-player-") as temp:
        work = Path(temp)
        size = (1920, 1080) if hd else (320, 180)
        command = [*([wine] if wine else []), path, "--headless", "--width", str(size[0]), "--height", str(size[1]),
                   "--ticks", "24", "--stride", "6", "--fx", "2" if hd else "1", "--rays", "native" if hd else "160",
                   "--aa", "taa" if hd else "off", "--filter", "off", "--view", "beauty", "--anisotropy", "4"]
        if neutral:
            command.extend(["--dlss", "off", "--frame-generation", "off", "--reflex", "off"])
        if hd:
            command.extend(["--lod", "2"])
        record = [*command, "--renderer", "software", "--demo", "--record", "game.tnr",
                  "--capture", "cpu.png", "--audio-out", "mix.wav", "--layout", "stereo", "--trace", "cpu.json"]
        code, log = run(record, temp)
        if code:
            return [test(tag, "fail", log[-480:])]
        replay = [*command, "--replay", "game.tnr"]
        code, log = run([*replay, "--renderer", "software", "--capture", "repeat.png",
                         "--trace", "replay.json"], temp)
        if code:
            return [test(tag, "fail", log[-480:])]
        results = []
        try:
            if not all(trace(work/name, "cpu", size) for name in ("cpu.json", "replay.json")):
                return [test(tag, "fail", "Incomplete CPU recording or replay trace")]
            reference = capture(work/"cpu.png", size)
            if reference != capture(work/"repeat.png", size):
                return [test(tag, "fail", "Demo and replay produced different pixels")]
            # A game can omit the mixer entirely. Keep file generation
            # distinct from actually hearing both output channels.
            audio = 0
            if (work/"mix.wav").exists():
                with wave.open(str(work/"mix.wav")) as clip:
                    audio = clip.getnframes()
                    if ((clip.getnchannels(), clip.getframerate(), clip.getsampwidth(), audio) != (2, 48000, 2, 19200)
                            or len(clip.readframes(audio)) != 4*audio):
                        return [test(tag, "fail", "Wrong length or format in offline audio")]
            results = [test(tag, "pass", f"Demo and playback matched at {size[0]}×{size[1]}",
                            frames=4, recording=sha256((work/"game.tnr").read_bytes()).hexdigest(),
                            image=reference, offlineAudioFrames=audio)]
            if evidence:
                evidence(work, "cpu.png", "repeat.png", "cpu.json", "replay.json", "game.tnr")
                if audio:
                    evidence(work, "mix.wav")
            code, log = run([*replay, "--renderer", "gpu", "--capture", "gpu.png",
                             "--trace", "trace.json"], temp)
            results.append(compute(tag, work, code, log, size))
            if evidence and results[-1]["metrics"].get("computeVerified"):
                evidence(work, "gpu.png", "trace.json")
            return results
        except (OSError, ValueError, zlib.error, TypeError, KeyError, wave.Error, EOFError) as error:
            return [*results, test(tag + ("-gpu" if results else ""), "fail", str(error))]


def trace(path, backend, size):
    events = json.loads(path.read_text(encoding="utf-8"))["traceEvents"]
    rows = [e["args"] for e in events if e.get("cat") == "tenon" and e.get("name") == "trace"
            and e.get("ph") == "X"]
    w, h = size
    hd = w == 1920
    expected = dict(stepBudget=6, backend=backend, width=w, height=h, view="beauty",
                    rays=w if hd else 160, rows=h if hd else 90, filmWidth=w, filmHeight=h,
                    aa="taa" if hd else "off", fx=2 if hd else 1, anisotropy=4, filter="off")
    return len(rows) == 4 and all(v["frame"] == i and all(v.get(k) == x for k,x in expected.items())
                                  for i, v in enumerate(rows))


def compute(tag, work, code, log, size):
    key = tag + "-gpu"
    if code:
        unavailable = code == 77 or "Vulkan 1.1 compute unavailable" in log
        return test(key, "blocked" if unavailable else "fail", log[-480:])
    digest = capture(work/"gpu.png", size)
    if not trace(work/"trace.json", "compute", size):
        return test(key, "fail", "Incomplete or non-compute playback")
    device = re.search(r"Tenon \| Vulkan compute RT \| (.+)", log)
    meta = re.search(r"Tenon \| Vulkan adapter \| type=(\d+) (.+)", log)
    physical = meta and meta[1] in ("1", "2") and tag != "emulated"
    detail = (device[1].strip() if device else "Unknown") + " · " + (meta[2].strip() if meta else "No device type")
    return test(key, "pass" if physical else "blocked", detail, frames=4, sha256=digest,
                deviceType=int(meta[1]) if meta else -1, computeVerified=True)
