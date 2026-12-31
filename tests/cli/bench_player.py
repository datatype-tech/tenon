#!/usr/bin/env python3
"""Exercise the installed library's report and cancellation paths without graphics hardware."""
import json
import os
from pathlib import Path
import sys
import time

args = sys.argv[1:]


def option(flag):
    return args[args.index(flag) + 1]


def sample(index, base):
    """Use all 32 offsets for a two-to-one reconstruction ratio, including wraparound."""
    value, weight = -.5, 1.0
    while index:
        index, digit = divmod(index, base)
        weight /= base
        value += digit * weight
    return value


latency = option("--trace") == "window.json"
prefix = "Tenon-Device-" if latency else "Tenon-Benchmark-"
assert Path.cwd().name.startswith(prefix)
assert os.environ["TENON_NGX_TRACE"] == "1"
assert not Path(os.environ["TENON_GAME_HOME"]).exists()
assert "--demo" in args and option("--save-dir") == "."
assert option("--trace") == ("window.json" if latency else "run.json")
assert option("--renderer") == option("--present") == "vulkan"
assert option("--ticks") == ("6" if latency else "112") and option("--stride") == "2"
assert "--no-audio" in args and "--profile" in args
height = int(option("--height"))
width = int(option("--width"))
if height == 720:
    time.sleep(15)
    raise SystemExit(77)
assert (width, height) in ((480, 270), (960, 600), (2560, 1080))
print("Tenon | Vulkan compute RT | Test software")
print("Tenon | Vulkan adapter | type=4 vendor=0x10005 device=0x0000 driver=12345")
image_mode = option("--dlss")
other = image_mode != "off"
if image_mode == "performance":
    time.sleep(3)
if image_mode == "ultra-performance":
    raise SystemExit(77)
if other:
    assert option("--dlss-rr") == "on" and option("--frame-generation") == "2x"
    mode = option("--reflex")
    assert mode in ("boost", "off")
    print("TEST ONLY | interface fixture")
    print("Tenon NGX: selected Test software (vendor=0x10005, driver=12345)")
    print("Tenon | Vulkan swapchain | Reflex boost | revision 2" if mode == "boost" else
          "Tenon | Vulkan swapchain | Reflex off | revision 0")
    print("Tenon | Vulkan NGX generation=2 maximum=6 target=0")
    assert (width, height) == (2560, 1080)
    preset = ["quality", "balanced", "performance"].index(image_mode) + 1
    print(f"Tenon | Vulkan NGX DLSS + RR 1280x540 -> 2560x1080 preset={preset} model=- target=0")
else:
    assert option("--rays") == "native" and option("--aa") == "off"
    assert option("--dlss") == option("--frame-generation") == "off"

events, serial, generated, clock = [], 0, 0, 100
timing = []
batch = None
for i in range(3 if latency else 56):
    extra = other and i > 0
    generated += int(extra)
    frame = dict(frame=i, stepBudget=2, backend="compute", width=width, height=height, view="beauty",
                 filmWidth=width, filmHeight=height, presentation="vulkan", rays=width, rows=height, aa="off")
    if other:
        timing.append(dict(id=i+100, inputToGpuUs=13400, gpuUs=7000))
        jitter = [sample(i % 32 + 1, base) for base in (2, 3)]
        frame.update(reflex=mode, nvPresent=i+100 if mode == "boost" else 0, rays=1280, rows=540, dlss=image_mode,
                     dlssModel="default", dlssTarget=0, dlssFrame=i+1, dlssReset=i == 0, dlssResets=1, jitter=jitter,
                     aa="dlss+rr", rayReconstruction=True, frameMultiplier=2, generated=int(extra),
                     totalGenerated=generated, frameTarget=0, frameLimit=6)
    if batch:
        frame["pacing"] = batch
    events.append(dict(name="trace", ph="X", cat="tenon", args=frame))
    batch = dict(presents=[], display=[], lost=0, errors=0, source="google" if other else "queue")
    for kind in (["generated", "real"] if extra else ["real"]):
        serial += 1
        clock += 5000 if extra else 20000
        batch["presents"].append(dict(id=serial, swap=1, frame=i, kind=kind, result="ok", startUs=clock))
        if other:
            batch["display"].append(dict(id=serial, swap=1, actualUs=clock+15000))
report = dict(traceEvents=events, presentation="vulkan", pacing=batch,
              reflex=mode if other else "off", nvTiming=timing)
Path(option("--trace")).write_text(json.dumps(report))
