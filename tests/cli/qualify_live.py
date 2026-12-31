"""Exercise parser contracts with fixtures. No fixture is exported as hardware evidence."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "editor/qualification"))
from evidence import capture
from live_checks import display, inspect_trace, latency
from profiles import ADAPTIVE, DYNAMIC, LIVE, LOW_LATENCY, NGX, RR, evaluations, fixed_factor
from rules import validate
import qualify_sample_checks
import qualify_pacing

HASHES = dict(client="0"*64, liveModule="1"*64)
SAMPLE = b"test"
HASH = sha256(SAMPLE).hexdigest()


def row(key, **m):
    return dict(id=key, status="pass", metrics=m, detail="parser fixture")


def record(key, metrics):
    tests = [row("linux", frames=4, image=HASH, recording=HASH, offlineAudioFrames=0),
             row("linux-gpu", frames=4, sha256=HASH, deviceType=2, computeVerified=True),
             row(key, **metrics)]
    return dict(schema="tenon.hardware/1", time="2026-12-30T00:00:00Z", system="fixture",
                build="parser", sha256=HASHES, tests=tests)


def rejects(fn, *args):
    try:
        fn(*args)
    except ValueError:
        return
    raise AssertionError("Unexpected acceptance of incomplete player evidence")


def encode(events):
    return json.dumps(dict(traceEvents=events)).encode()


def stream(key):
    out = []
    lines = []
    total = 0
    for i in range(evaluations(key)):
        w = 1920 if NGX[key] == "dlaa" else 1280
        if key in DYNAMIC:
            w -= i // 6 * 96
        r = dict(frame=i, stepBudget=1, backend="compute", width=1920, height=1080,
                 filmWidth=1920, filmHeight=1080, rays=w, rows=w*9//16, view="beauty",
                 dlss=NGX[key], dlssFrame=i+1, dlssReset=i == 0, dlssResets=1, dlssMs=16.67,
                 dlssTarget=1000 if key in DYNAMIC else 0, rayReconstruction=key in RR)
        if key in DYNAMIC:
            r.update(dlssMinimum="640x360")
        if display(key):
            r.update(presentation="vulkan", reflex=latency(key))
            factor = fixed_factor(key)
            if key == ADAPTIVE:
                factor = (2, 4, 6)[i]
                r.update(frameTarget=240)
            if factor:
                n = factor - 1 if i else 0
                total += n
                r.update(frameLimit=6, frameMultiplier=factor, generated=n, totalGenerated=total,
                         hudAlpha=True, hudPixels=150+i)
                lines.extend(["Tenon Vulkan swapchain: presented intermediate"] * n)
            lines.append("Tenon Vulkan swapchain: presented real")
            if key in LOW_LATENCY:
                lines.append(f"Tenon Reflex: presented frame={i+1}")
                r.update(nvPresent=i+1)
                if i == 2:
                    r.update(nvTiming=[dict(id=1, simUs=3, submitUs=8, gpuUs=450, inputToGpuUs=567)])
        out.append(dict(name="trace", cat="tenon", ph="X", args=r))
    return out, "\n".join(lines)


def verify_case(root, name, key, matrix):
    events, log = stream(key)
    data = encode(events)
    m = inspect_trace(key, data, log)
    m.update(platform="linux", deviceType=2, vendor=4318, adapter="NVIDIA RTX fixture",
             traceSha256=sha256(data).hexdigest(), clientSha256=HASHES["client"],
             liveModuleSha256=HASHES["liveModule"], sha256=HASH)
    candidate = validate(record(name, m))
    matrix.append([name, m, True])
    qualify_sample_checks.check(root, name, key, m, matrix, data, log, record, rejects)
    for field, value in (("vendor", 0), ("clientSha256", HASH), ("adapter", "llvmpipe"), ("deviceType", 4),
                         ("liveModuleSha256", HASH), ("traceSha256", None), ("mode", ""), ("platform", "emulated"),
                         ("rayReconstruction", not m["rayReconstruction"]), ("resets", 2), ("evaluations", 0),
                         ("hudPixels", [1, 0, 2]), ("generated", 888), ("presented", 0), ("inputs", [])):
        if field in m:
            bad = dict(m, **{field: value})
            rejects(validate, record(name, bad))
            matrix.append([name, bad, False])
    if display(key):
        qualify_pacing.client(key, events, log, m, inspect_trace)
        rejects(inspect_trace, key, data, log.replace("presented real", "presented intermediate", 1))
    rejects(inspect_trace, key, encode(events[:-1]), log)
    events[1]["args"]["dlssReset"] = True
    rejects(inspect_trace, key, encode(events), log)
    trace = root / (name+".json")
    image = root / (name+".png")
    trace.write_bytes(data)
    image.write_bytes(SAMPLE)
    target = root / "result"
    source, label = capture(root, candidate, name, target)
    assert "NVIDIA" in label and target.read_bytes() == SAMPLE and source["binary"] == HASHES["client"]
    trace.write_bytes(encode(events))
    rejects(capture, root, candidate, name, target)
    changed = dict(m, traceSha256=sha256(trace.read_bytes()).hexdigest())
    rejects(capture, root, record(name, changed), name, target)
    candidate["tests"].pop(1)
    rejects(validate, candidate)


def main():
    matrix = []
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        for name, key in LIVE.items():
            verify_case(root, name, key, matrix)
        if shutil.which("node"):
            subprocess.run(["node", ROOT/"tests/portable/live_matrix.mjs"], text=True, check=True,
                           input=json.dumps(matrix), timeout=30)
        for flag in ("--live-suite", "--require=live-dlss"):
            p = subprocess.run([sys.argv[1], "qualify", "run", flag, "-o", root/"out.json"],
                               text=True, capture_output=True, env=dict(os.environ, VK_DRIVER_FILES="/missing"))
            assert p.returncode == 2 and "require --client" in p.stderr
    print(len(LIVE), "player profiles,", len(matrix), "record validation cases")


if __name__ == "__main__":
    main()
