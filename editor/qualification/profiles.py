"""Shared NVIDIA mode contracts for engine and exported player evidence."""
import re

DYNAMIC = ("dlss-dynamic", "dlss-dynamic-rr", "dlss-dynamic-fg")
NGX = {"dlss": "quality", "dlss-balanced": "balanced", "dlss-performance": "performance",
       "dlss-ultra": "ultra-performance", "dlaa": "dlaa", "dlss-rr": "quality", "reflex": "quality",
       "dlss-rr-dlaa": "dlaa", "dlss-combined": "quality", "dlss-adaptive": "quality", "dlss-hud": "quality",
       **{k: "quality" for k in DYNAMIC}, "reflex-boost": "quality", **{f"dlss-fg{n}": "quality" for n in range(2, 7)}}
RR = {"dlss-dynamic-rr", "dlss-dynamic-fg", "dlss-rr", "dlss-rr-dlaa", "dlss-combined", "dlss-adaptive", "dlss-hud"}
LOW_LATENCY = {"reflex", "reflex-boost", "dlss-combined"}
ADAPTIVE = "dlss-adaptive"
LIVE = {"live-" + k: k for k in NGX}


def check_hud(metrics):
    """Check all three device frames, including the history reset."""
    for name, low, high in (("hudDraws", 3, 16384), ("hudUploaded", 0, 16 * 1024**2)):
        values = metrics.get(name)
        if not isinstance(values, list) or len(values) != 3 or any(
                type(v) is not int or not low <= v <= high for v in values):
            raise ValueError("Incomplete HUD counters")
    if metrics.get("hudAlpha") is not True or not metrics["hudUploaded"][0]:
        raise ValueError("Missing device HUD input")


def fixed_factor(key):
    if key.startswith("dlss-fg"):
        return int(key[-1])
    return 2 if key in ("dlss-combined", "dlss-dynamic-fg", "dlss-hud") else 0


def evaluations(key):
    return 14 if key in DYNAMIC else 3


def check_dimensions(key, metrics):
    """The controller starts at the preset optimum and can only shrink in fourteen frames."""
    def shape(value):
        if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{0,3}x[1-9][0-9]{0,3}", value):
            raise ValueError("Invalid input dimension")
        return tuple(map(int, value.split("x")))
    sizes = metrics.get("inputs")
    w, h = shape(metrics.get("input"))
    low, short = shape(metrics.get("minimum"))
    if (metrics.get("targetFps") != 1000 or not (640 <= low < w and 1 <= short < h)
            or not isinstance(sizes, list) or len(sizes) != evaluations(key)
            or sizes[0] != metrics["input"] or sizes[-1] == sizes[0]):
        raise ValueError("Dynamic resolution transition missing")
    last = 0
    x, y = w, h
    for i, size in enumerate(sizes):
        a, b = shape(size)
        if not (low <= a <= x and short <= b <= y):
            raise ValueError("Out-of-range dynamic input")
        if (a, b) != (x, y):
            if i - last < 6 or a == x:
                raise ValueError("Unexpected dynamic input cadence")
            x, y, last = a, b, i


def adaptive_counts(factors, maximum):
    if (type(maximum) is not int or not 2 <= maximum <= 6 or not isinstance(factors, list)
            or len(factors) != 3 or factors[0] != 2
            or any(type(f) is not int or not 1 <= f <= maximum for f in factors)):
        raise ValueError("Adaptive factors exceed device capabilities")
    return [0 if i == 0 or factors[i-1] == 1 else n - 1 for i, n in enumerate(factors)]


def check_timings(samples):
    if not isinstance(samples, list) or len(samples) > 3:
        raise ValueError("Invalid timing list")
    last = 0
    required = {"id", "simUs", "submitUs", "gpuUs", "inputToGpuUs"}
    for item in samples:
        if (not isinstance(item, dict) or not required.issubset(item)
                or item.keys() - required - {"driverUs", "queueUs", "presentUs"}
                or any(type(x) is not int or not 0 <= x <= 2**53 - 1 for x in item.values())
                or not last < item["id"] <= 3 or item["inputToGpuUs"] < item["gpuUs"]):
            raise ValueError("Incomplete or unordered NVIDIA timing data")
        last = item["id"]


def check_live_hud(metrics):
    """Require a nonempty R8 coverage image on every real player frame."""
    pixels = metrics.get("hudPixels")
    if (metrics.get("hudAlpha") is not True or not isinstance(pixels, list) or len(pixels) != 3
            or any(type(n) is not int or not 0 < n <= 1920*1080 for n in pixels)):
        raise ValueError("Incomplete Live HUD coverage")


def check_profile(key, metrics, live=False):
    """Validate the requested profile after deciding which renderer produced the image."""
    if not isinstance(metrics.get("sha256"), str) or not re.fullmatch(r"[a-f0-9]{64}", metrics["sha256"]):
        raise ValueError("Missing NGX image digest")
    frames = evaluations(key)
    if key in DYNAMIC:
        check_dimensions(key, metrics)
    if key in NGX and (metrics.get("evaluations") != frames or type(metrics.get("resets")) is not int
                          or metrics["resets"] != 1):
        raise ValueError("Incomplete NGX evaluation")
    if key in NGX and (live or key != "dlss" or "mode" in metrics):
        size = metrics.get("input")
        if (metrics.get("mode") != NGX[key] or metrics.get("rayReconstruction") is not (key in RR)
                or not isinstance(size, str) or not re.fullmatch(r"[1-9]\d{0,3}x[1-9]\d{0,3}", size)):
            raise ValueError("NGX settings mismatch")
        w, h = map(int, size.split("x"))
        if not (480 <= w <= 1920 and 270 <= h <= 1080) or (NGX[key] == "dlaa" and size != "1920x1080"):
            raise ValueError("NGX input dimensions mismatch")
    if key == "dlss-hud":
        if live:
            check_live_hud(metrics)
        else:
            check_hud(metrics)
    factor = fixed_factor(key)
    if factor or key in LOW_LATENCY or key == ADAPTIVE:
        generated = (frames - 1) * max(0, factor - 1)
        if key == ADAPTIVE:
            generated = sum(adaptive_counts(metrics.get("factors"), metrics.get("maximum")))
            if metrics.get("targetHz") != 240:
                raise ValueError("Unexpected adaptive target")
        if (metrics.get("presentation") != "vulkan" or metrics.get("presented") != frames + generated
                or (factor and metrics.get("multiplier") != factor)
                or ((factor or key == ADAPTIVE) and metrics.get("generated") != generated)):
            raise ValueError("Missing frame generation evidence")
    if "pacing" in metrics or (not live and "traceSha256" in metrics):
        from pacing import validate
        validate(metrics, metrics["presented"] if factor or key in LOW_LATENCY or key == ADAPTIVE else 0)
    if key in LOW_LATENCY:
        if metrics.get("latencyFrames") != 3:
            raise ValueError("Missing latency markers")
        if "nvTiming" in metrics or key != "reflex":
            check_timings(metrics.get("nvTiming"))
        if key == "reflex-boost" and not metrics["nvTiming"]:
            raise ValueError("Driver timings unavailable")
