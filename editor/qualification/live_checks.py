"""Probe the packaged player on a native desktop and retain each real input trace."""
from hashlib import sha256
import json
import pacing
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import zlib

from probes import capture, run, test
from ngx_status import diagnostic
from frame_contract import PROFILES
from frame_archive import filename
from live_samples import sample, trace_name
from profiles import (ADAPTIVE, DYNAMIC, LIVE, LOW_LATENCY, NGX, RR, adaptive_counts,
                      check_profile, evaluations, fixed_factor)


def collect(path, tests, hashes, wanted, retain, frames=False):
    """Check the exact adjacent module loaded by the exported player."""
    tag = "windows" if path.suffix.lower() == ".exe" else "linux"
    module = path.with_name("tenon_ngx.dll" if tag == "windows" else "libtenon_ngx.so")
    native = any(t["id"] == tag + "-gpu" and t["status"] == "pass" for t in tests)
    reason = ""
    if not native:
        reason = "Requires a native desktop GPU replay. Emulation and software adapters are excluded."
    elif not module.is_file():
        reason = "No NGX module beside the player"
    else:
        hashes["liveModule"] = sha256(module.read_bytes()).hexdigest()
    for name, key in LIVE.items():
        if name not in wanted:
            continue
        if reason:
            yield test(name, "blocked", reason)
            continue
        with TemporaryDirectory(prefix="tenon-live-qa-") as tmp:
            work = Path(tmp)
            row = probe(path, tag, name, key, hashes, work, frames and key in PROFILES)
            if retain and row["status"] == "pass":
                retain(work, name + ".png", name + ".json")
                if "frameEvidence" in row["metrics"]:
                    retain(work, filename(name), trace_name(name))
            yield row
    if not reason and (hashes["liveModule"] != sha256(module.read_bytes()).hexdigest()
                       or hashes["client"] != sha256(path.read_bytes()).hexdigest()):
        raise ValueError("Player or NGX module changed during qualification")


def display(key):
    return bool(fixed_factor(key) or key == ADAPTIVE or key in LOW_LATENCY)


def latency(key):
    return "boost" if key == "reflex-boost" else "on" if key in LOW_LATENCY else "off"


def probe(path, tag, name, key, hashes, work, frames=False):
    if display(key) and tag == "linux" and not (os.getenv("DISPLAY") or os.getenv("WAYLAND_DISPLAY")):
        return test(name, "blocked", "Requires a Vulkan window on the selected GPU")
    factor = fixed_factor(key)
    generation = "auto" if key == ADAPTIVE else f"{factor}x" if factor else "off"
    cmd = [path, "--renderer", "gpu", "--width", "1920", "--height", "1080",
           "--dlss", NGX[key], "--dlss-rr", "on" if key in RR else "off",
           "--dlss-target", "1000" if key in DYNAMIC else "0", "--frame-generation", generation,
           "--no-audio", "--stride", "1", "--ticks", str(evaluations(key)), "--demo"]
    if key == ADAPTIVE:
        cmd.extend(["--frame-target", "240"])
    env = {"TENON_NGX_TRACE": "1", "TENON_DLSS_UI_ALPHA": "1"}
    code, info = run([*cmd, "--dlss-info"], work, env)
    if code == 77:
        return test(name, "blocked", info[-480:], **diagnostic(info))
    if code or "Tenon | Vulkan NGX DL" not in info or "TEST ONLY" in info:
        return test(name, "fail", "Cannot confirm NGX startup. " + info[-380:], **diagnostic(info))
    cmd.extend(["--window", "--present", "vulkan"] if display(key) else ["--headless"])
    cmd.extend(["--reflex", latency(key)])
    code, log = run([*cmd, "--trace", name + ".json", "--capture", name + ".png"], work, env)
    if code == 77:
        return test(name, "blocked", log[-480:], **diagnostic(log))
    if code or any(s in log for s in ("TEST ONLY", "VUID-", "Validation Error")):
        return test(name, "fail", log[-480:], **diagnostic(log))
    gpu = re.search(r"Tenon \| Vulkan compute RT \| (NVIDIA [^\r\n]*RTX[^\r\n]*)", log)
    device = re.search(r"Tenon \| Vulkan adapter \| type=([12]) vendor=0x10de\b", log)
    if not gpu or not device:
        return test(name, "blocked", "No physical NVIDIA RTX adapter in the player log")
    try:
        data = (work / (name + ".json")).read_bytes()
        m = inspect_trace(key, data, log)
        m.update(diagnostic(log))
        if key == "reflex-boost" and not m["nvTiming"]:
            return test(name, "blocked", "No driver timings available")
        if key == "dlss-hud" and not all(m["hudPixels"]):
            return test(name, "blocked", "The selected game did not draw a HUD on every frame")
        m.update(platform=tag, vendor=4318, deviceType=int(device[1]), adapter=gpu[1],
                 clientSha256=hashes["client"], liveModuleSha256=hashes["liveModule"],
                 traceSha256=sha256(data).hexdigest(), sha256=capture(work / (name + ".png"), (1920, 1080)))
        check_profile(key, m, True)
        if frames:
            evidence, reason = sample(name, cmd, work, env, m)
            if not evidence:
                return test(name, "blocked", reason)
            m["frameEvidence"] = evidence
    except (OSError, ValueError, KeyError, TypeError, AttributeError, zlib.error) as error:
        return test(name, "fail", "Invalid player evidence. " + str(error))
    return test(name, "pass", f"{gpu[1]} · {m['input']} → 1920x1080", **m)


def inspect_trace(key, data, log=None):
    """Rebuild counters from each evaluation and correlate with the order of successful presents."""
    doc = json.loads(data)
    rows = [e["args"] for e in doc["traceEvents"]
            if e.get("cat") == "tenon" and e.get("name") == "trace" and e.get("ph") == "X"]
    n = evaluations(key)
    if len(rows) != n:
        raise ValueError("Unexpected number of real frames")
    rr = key in RR
    expected = dict(backend="compute", stepBudget=1, width=1920, height=1080, filmWidth=1920, filmHeight=1080,
                    dlss=NGX[key], rayReconstruction=rr, view="beauty", dlssResets=1,
                    dlssTarget=1000 if key in DYNAMIC else 0)
    if display(key):
        expected.update(presentation="vulkan", reflex=latency(key))
    for i, row in enumerate(rows):
        if (row["frame"] != i or row["dlssFrame"] != i+1 or row["dlssReset"] is not (i == 0)
                or any(row.get(k) != v for k, v in expected.items()) or not 0 < row["dlssMs"] <= 1000):
            raise ValueError(f"Unexpected Live reconstruction at frame {i+1}")
    inputs = [f"{r['rays']}x{r['rows']}" for r in rows]
    m = dict(mode=NGX[key], input=inputs[0], evaluations=n, resets=1, rayReconstruction=rr)
    if key in DYNAMIC:
        minimum, = {r["dlssMinimum"] for r in rows}
        m.update(minimum=minimum, inputs=inputs, targetFps=1000)
    elif len(set(inputs)) != 1:
        raise ValueError("Unexpected change of input size")
    if key == "dlss-hud":
        m.update(hudAlpha=all(r["hudAlpha"] is True for r in rows), hudPixels=[r["hudPixels"] for r in rows])
    if display(key):
        check_presents(key, rows, m, log, doc)
    elif "pacing" in doc or any(r.get("presentation") or "generated" in r or "pacing" in r for r in rows):
        raise ValueError("Unexpected window or generation during headless reconstruction")
    return m


def check_presents(key, rows, m, log, doc):
    factor = fixed_factor(key)
    counts = [0] + [max(0, factor - 1)] * (len(rows) - 1)
    if factor or key == ADAPTIVE:
        factors = [r["frameMultiplier"] for r in rows]
        maximum, = {r["frameLimit"] for r in rows}
        if key == ADAPTIVE:
            target, = {r["frameTarget"] for r in rows}
            counts = adaptive_counts(factors, maximum)
            m.update(factors=factors, maximum=maximum, targetHz=target)
        elif factors != [factor] * len(rows) or not factor <= maximum <= 6:
            raise ValueError("Incorrect multiplier or unsupported frame count")
        else:
            m["multiplier"] = factor
        m["generated"] = sum(counts)
    elif any("generated" in r for r in rows):
        raise ValueError("Unexpected frame generation")
    for i, row in enumerate(rows):
        if (row.get("generated", 0) != counts[i] or row.get("totalGenerated", 0) != sum(counts[:i+1])):
            raise ValueError("Missing generated frame")
    order = [kind for n in counts for kind in ["intermediate"] * n + ["real"]]
    if log is not None and re.findall(r"Tenon Vulkan swapchain: presented (\w+)", log) != order:
        raise ValueError("Incomplete or reordered Vulkan presentations")
    m.update(presentation="vulkan", presented=len(order))
    if "pacing" in doc or any("pacing" in row for row in rows):
        m["pacing"] = pacing.summarize(doc, rows, counts)
    if key in LOW_LATENCY:
        ids = [r["nvPresent"] for r in rows]
        if (ids != [1, 2, 3] or log is not None and
                re.findall(r"Tenon Reflex: presented frame=(\d+)", log) != ["1", "2", "3"]):
            raise ValueError("Missing Reflex markers")
        m.update(latencyFrames=len(ids), nvTiming=pacing.latency(doc, rows))
