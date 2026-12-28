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
    try:
        p = subprocess.run(command, cwd=folder, env=env, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, timeout=240)
        return p.returncode, p.stdout.decode("utf-8", "replace").strip()
    except subprocess.TimeoutExpired:
        return 1, "Timed out after 240 s"


def capture(path, size):
    data = path.read_bytes()
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or len(data) < 45:
        raise ValueError("Missing PNG header")
    pos, parts, done = 8, [], False
    while pos + 12 <= len(data):
        length, key = struct.unpack_from(">I4s", data, pos)
        end = pos + 8 + length
        if (end+4 > len(data) or
                zlib.crc32(data[pos+4:end]) != int.from_bytes(data[end:end+4], "big")):
            raise ValueError("Invalid PNG chunk")
        if pos == 8 and (key != b"IHDR" or length != 13 or struct.unpack_from(">II", data, pos+8) != size):
            raise ValueError("Unexpected image size")
        if key == b"IDAT":
            parts.append(data[pos+8:end])
        pos = end + 4
        if key == b"IEND":
            done = True
            break
    pixels = zlib.decompress(b"".join(parts))
    if not done or pos != len(data) or len(pixels) < 3*size[0]*size[1] or not any(pixels):
        raise ValueError("Incomplete image")
    return sha256(data).hexdigest()


def full(engine, device):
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
        if "NGX compiled" not in info:
            results.append(test("dlss", "blocked", "No NVIDIA NGX provider in this build"))
        elif results[-1]["status"] != "pass":
            results.append(test("dlss", "blocked", "NVIDIA KHR hardware probe did not pass"))
        else:
            results.append(dlss(engine, args, folder))
        return results


def dlss(engine, args, folder):
    output = Path(folder) / "dlss.png"
    code, log = run([engine, *args, "--upscaler", "dlss", "--scene", "gallery",
                     "--width", "1920", "--height", "1080", "--frames", "3", "--fps", "30",
                     "--spp", "1", "--bounces", "1", "--orbit", "9", "-o", output],
                    folder, {"TENON_NGX_TRACE": "1"})
    if code == 77:
        return test("dlss", "blocked", log[-480:])
    phases = re.findall(r"Tenon NGX: evaluated 1280x720 -> 1920x1080 reset=(\d+)", log)
    if code or phases != ["1", "0", "0"]:
        return test("dlss", "fail", "Expected a reset and two accumulated frames. " + log[-390:])
    try:
        digest = capture(output, (1920, 1080))
    except (OSError, ValueError, zlib.error) as error:
        return test("dlss", "fail", str(error))
    return test("dlss", "pass", "NGX Super Resolution 1280×720 → 1920×1080",
                evaluations=3, resets=1, sha256=digest)


def physical_windows():
    if sys.platform != "win32":
        return False
    import ctypes
    return not hasattr(ctypes.windll.ntdll, "wine_get_version")


def desktop(path, wine=None):
    windows = path.suffix.lower() == ".exe"
    native = physical_windows() if windows else sys.platform == "linux"
    if wine:
        native = False
    tag = ("windows" if windows else "linux") if native else "emulated"
    with TemporaryDirectory(prefix="tenon-player-") as temp:
        work = Path(temp)
        command = [*([wine] if wine else []), path, "--headless", "--width", "320", "--height", "180",
                   "--ticks", "24", "--stride", "6", "--fx", "1", "--rays", "160"]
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
            if not all(trace(work/name, "cpu") for name in ("cpu.json", "replay.json")):
                return [test(tag, "fail", "Incomplete CPU recording or replay trace")]
            reference = capture(work/"cpu.png", (320, 180))
            if reference != capture(work/"repeat.png", (320, 180)):
                return [test(tag, "fail", "Demo and replay produced different pixels")]
            # A game can omit the mixer entirely. Keep file generation
            # distinct from actually hearing both output channels.
            audio = 0
            if (work/"mix.wav").exists():
                with wave.open(str(work/"mix.wav")) as clip:
                    audio = clip.getnframes()
                    if (clip.getnchannels(), clip.getframerate(), audio) != (2, 48000, 19200):
                        return [test(tag, "fail", "Wrong length or format in offline audio")]
            results = [test(tag, "pass", "Demo and playback matched at 320×180",
                            frames=4, recording=sha256((work/"game.tnr").read_bytes()).hexdigest(),
                            image=reference, offlineAudioFrames=audio)]
            code, log = run([*replay, "--renderer", "gpu", "--capture", "gpu.png",
                             "--trace", "trace.json"], temp)
            results.append(compute(tag, work, code, log))
            return results
        except (OSError, ValueError, zlib.error, TypeError, KeyError, wave.Error, EOFError) as error:
            return [*results, test(tag + ("-gpu" if results else ""), "fail", str(error))]


def trace(path, backend):
    events = json.loads(path.read_text(encoding="utf-8"))["traceEvents"]
    rows = [e["args"] for e in events if e.get("cat") == "tenon" and e.get("name") == "trace"
            and e.get("ph") == "X"]
    return len(rows) == 4 and all((v["frame"], v["stepBudget"], v["backend"], v["width"], v["height"]) ==
                                  (i, 6, backend, 320, 180) for i, v in enumerate(rows))


def compute(tag, work, code, log):
    key = tag + "-gpu"
    if code:
        unavailable = code == 77 or "Vulkan 1.1 compute unavailable" in log
        return test(key, "blocked" if unavailable else "fail", log[-480:])
    digest = capture(work/"gpu.png", (320, 180))
    if not trace(work/"trace.json", "compute"):
        return test(key, "fail", "Incomplete or non-compute playback")
    device = re.search(r"Tenon \| Vulkan compute RT \| (.+)", log)
    meta = re.search(r"Tenon \| Vulkan adapter \| type=(\d+) (.+)", log)
    physical = meta and meta[1] in ("1", "2") and tag != "emulated"
    detail = (device[1].strip() if device else "Unknown") + " · " + (meta[2].strip() if meta else "No device type")
    return test(key, "pass" if physical else "blocked", detail, frames=4, sha256=digest,
                deviceType=int(meta[1]) if meta else -1, computeVerified=True)
