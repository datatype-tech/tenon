"""Qualify each requested NGX profile on the selected physical adapter using actual render evaluations."""
from pathlib import Path
import json
import os
import re
import zlib

from probes import run, test, capture
from pacing import engine_trace
from ngx_status import diagnostic
from frame_contract import PROFILES
from frame_archive import filename, sample
from rules import (ADAPTIVE, DYNAMIC, LOW_LATENCY, NGX, RR, adaptive_counts, check_dimensions,
                   check_hud, check_timings, evaluations, fixed_factor)


def collect(engine, args, folder, wanted, blocked, retain, frames=False):
    for key in NGX:
        if key != "dlss" and key not in wanted:
            continue
        row = test(key, "blocked", blocked) if blocked else probe(key, engine, args, folder, frames and key in PROFILES)
        if retain and row["status"] == "pass":
            retain(Path(folder), key + ".png")
            if "pacing" in row["metrics"]:
                retain(Path(folder), key + ".json")
            if "frameEvidence" in row["metrics"]:
                retain(Path(folder), filename(key))
        yield row


def probe(key, engine, args, folder, frames=False):
    mode = NGX[key]
    rr = key in RR
    multiplier = fixed_factor(key)
    window = multiplier or key in LOW_LATENCY or key == ADAPTIVE
    generation = "auto" if key == ADAPTIVE else f"{multiplier}x" if multiplier else "off"
    if window and not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        return test(key, "blocked", "A Vulkan window on the selected GPU is required")
    scene = "prologue" if key == "dlss-hud" else "gallery"
    cmd = [engine, *args, "--dlss", mode, "--scene", scene, "--width", "1920",
           "--height", "1080", "--dlss-rr", "on" if rr else "off",
           "--frame-generation", generation]
    if key == ADAPTIVE:
        cmd.extend(["--frame-target", "240"])
    if key in DYNAMIC:
        cmd.extend(["--dlss-target", "1000"])
    code, log = run([*cmd, "--dlss-info"], folder)
    if code == 77:
        return test(key, "blocked", log[-480:], **diagnostic(log))
    if code or "NGX startup OK" not in log:
        return test(key, "fail", "Cannot confirm NGX startup. " + log[-380:], **diagnostic(log))
    cmd.extend(["--window", "--present", "vulkan"] if window else ["--headless"])
    if key in LOW_LATENCY:
        cmd.extend(["--reflex", "boost" if key == "reflex-boost" else "on"])
    motion = ["--time", "0.8"] if key == "dlss-hud" else ["--orbit", "9"]
    output = Path(folder) / (key + ".png")
    cmd.extend(["--frames", str(evaluations(key)), "--fps", "30", "--spp", "1", "--bounces", "1", *motion])
    trace = Path(folder) / (key + ".json")
    record = ["--trace", trace] if window else []
    code, log = run([*cmd, *record, "-o", output], folder, {"TENON_NGX_TRACE": "1"})
    if code == 77:
        return test(key, "blocked", log[-480:], **diagnostic(log))
    if code or "VUID-" in log or "Validation Error" in log:
        return test(key, "fail", log[-480:], **diagnostic(log))
    try:
        metrics = inspect_trace(key, mode, log, multiplier)
        metrics.update(diagnostic(log))
        if window:
            from evidence import regular
            metrics.update(engine_trace(key, regular(trace).read_bytes(), metrics))
        digest = capture(output, (1920, 1080))
        if key == "reflex-boost" and not metrics["nvTiming"]:
            return test(key, "blocked", "Latency markers received, driver timings unavailable", **metrics)
        if frames:
            archive, reason = sample(key, cmd, folder)
            if not archive:
                return test(key, "blocked", reason, **metrics)
            metrics["frameEvidence"] = archive
    except (OSError, ValueError, zlib.error) as error:
        return test(key, "fail", str(error))
    label = f"{key} · {mode} · {metrics['input']} → 1920x1080"
    return test(key, "pass", label, sha256=digest, **metrics)


def inspect_trace(key, mode, log, multiplier):
    frames = re.findall(r"Tenon NGX: evaluated (\d+x\d+) -> 1920x1080 reset=(\d+)", log)
    count = evaluations(key)
    if [reset for _, reset in frames] != ["1"] + ["0"] * (count - 1):
        raise ValueError("Expected exactly one reset followed by continuous evaluations")
    if key not in DYNAMIC and len({size for size, _ in frames}) != 1:
        raise ValueError("Unexpected input size change")
    size = frames[0][0]
    label = ("DLAA" if mode == "dlaa" else "DLSS") + (" + RR" if key in RR else "")
    setup = f"Tenon NGX: {label} {size} -> 1920x1080 mode={mode}"
    w, h = map(int, size.split("x"))
    if (setup not in log.splitlines() or not (480 <= w <= 1920 and 270 <= h <= 1080)
            or (mode == "dlaa" and size != "1920x1080")):
        raise ValueError("Unexpected NGX feature, profile or resolution")
    metrics = dict(mode=mode, input=size, evaluations=count, resets=1, rayReconstruction=key in RR)
    if key == "dlss-hud":
        draws = re.findall(r"Tenon Vulkan HUD: draws=(\d+) uploaded=(\d+) alpha=(\d+)", log)
        inputs = re.findall(r"Tenon NGX: device HUD serial=(\d+) alpha=(\d+)", log)
        if inputs != [(str(i), "1") for i in range(1, 4)]:
            raise ValueError("Missing per-frame device HUD and R8 coverage inputs")
        metrics.update(hudDraws=[int(d) for d, _, _ in draws], hudUploaded=[int(n) for _, n, _ in draws],
                       hudAlpha=all(a == "1" for _, _, a in draws))
        check_hud(metrics)
    if key in DYNAMIC:
        ranges = re.findall(r"Tenon NGX: input range (\d+x\d+)\.\.(\d+x\d+) target=1000\b", log)
        if len(ranges) != 1 or ranges[0][1] != size:
            raise ValueError("Missing or conflicting driver interval")
        metrics.update(targetFps=1000, minimum=ranges[0][0], inputs=[s for s, _ in frames])
        check_dimensions(key, metrics)
    factors = [max(1, multiplier)] * count
    counts = [0] + [factors[0] - 1] * (count - 1)
    if key == ADAPTIVE:
        limits = re.findall(r"Tenon NGX: adaptive range=1\.\.(\d+) target=240\b", log)
        if len(limits) != 1:
            raise ValueError("Missing adaptive capability range")
        factors = [int(n) for n in re.findall(r"Tenon NGX: adaptive factor=(\d+) hz=240\b", log)]
        counts = adaptive_counts(factors, int(limits[0]))
        metrics.update(factors=factors, maximum=int(limits[0]), targetHz=240)
    if multiplier or key in LOW_LATENCY or key == ADAPTIVE:
        if "Tenon Vulkan presentation: 1920x1080," not in log:
            raise ValueError("No Vulkan swapchain")
        presentations = re.findall(r"Tenon Vulkan swapchain: presented (\w+)", log)
        expected = [kind for n in counts for kind in ["intermediate"] * n + ["real"]]
        if presentations != expected:
            raise ValueError("Missing or reordered Vulkan presents")
        metrics.update(presentation="vulkan", presented=len(presentations))
    if multiplier or key == ADAPTIVE:
        draws = re.findall(r"Tenon NGX: generated=(\d+) reset=(\d+)", log)
        wanted = [(str(n), str(int(n == 0))) for n, f in zip(counts, factors) if f > 1]
        if draws != wanted:
            raise ValueError("Missing frame generation evaluations")
        metrics["generated"] = sum(counts)
        if multiplier:
            metrics["multiplier"] = multiplier
    if key in LOW_LATENCY:
        markers = re.findall(r"Tenon NV latency: presented frame=(\d+)", log)
        latency = "boost" if key == "reflex-boost" else "on"
        if markers != ["1", "2", "3"] or f"NV low latency {latency}" not in log:
            raise ValueError("Expected low-latency input and present markers on three real frames")
        timings = []
        for payload in re.findall(r"^Tenon NV timing: (.+)$", log, re.MULTILINE):
            samples = json.loads(payload)
            check_timings(samples)
            timings.extend(samples)
        check_timings(timings)
        metrics.update(latencyFrames=len(markers), nvTiming=timings)
    return metrics
