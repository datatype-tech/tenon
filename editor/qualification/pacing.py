"""Correlate Vulkan queue calls and asynchronously reported presentation timestamps."""
from hashlib import sha256
import json
import re

MAX = 2**53 - 1


def natural(n, limit=MAX):
    return type(n) is int and 0 <= n <= limit


def validate(metrics, expected):
    """Check bounded counters in an offline hardware matrix, including absent display timings."""
    p = metrics.get("pacing")
    keys = {"source", "queuePairs", "queueP95Us", "callP95Us", "displayed", "screenPairs",
            "screenP95Us", "redraws", "errors"}
    digest = metrics.get("traceSha256")
    if (not expected or not isinstance(digest, str) or not re.fullmatch("[0-9a-f]{64}", digest)
            or not isinstance(p, dict) or p.keys() != keys or p["source"] not in ("queue", "google")
            or not all(natural(p[k]) for k in ("redraws", "errors", "callP95Us"))
            or not natural(p["queuePairs"], expected - 1) or not natural(p["displayed"], expected)
            or not natural(p["screenPairs"], min(p["queuePairs"], max(0, p["displayed"] - 1)))
            or (p["source"] == "queue" and (p["displayed"] or p["errors"]))):
        raise ValueError("Invalid Vulkan pacing evidence")
    for prefix in ("queue", "screen"):
        time = p[prefix + "P95Us"]
        if p[prefix + "Pairs"]:
            if not natural(time) or (prefix == "screen" and not time):
                raise ValueError("Invalid Vulkan pacing percentile")
        elif time is not None:
            raise ValueError("Unexpected time without adjacent samples")


def percentile(samples):
    """Nearest-rank 95th percentile of valid adjacent durations, in integer microseconds."""
    return sorted(samples)[(len(samples)*95 - 1)//100] if samples else None


def batches(document, rows):
    """An actual display report may arrive after the last trace stage."""
    sources, slots, seen, errors = set(), [], {}, 0
    for row in [*rows, document]:
        if "pacing" not in row:
            continue
        b = row["pacing"]
        if (not isinstance(b, dict) or b.get("source") not in ("queue", "google")
                or not natural(b.get("lost"), 0) or not natural(b.get("errors"))
                or any(not isinstance(b.get(k), list) or len(b[k]) > 64 for k in ("presents", "display"))
                or (b["source"] == "queue" and (b["display"] or b["errors"]))):
            raise ValueError("Incomplete presentation batch")
        sources.add(b["source"])
        errors += b["errors"]
        slots.extend(b["presents"])
        for s in b["display"]:
            if (not isinstance(s, dict) or not all(natural(s.get(k)) for k in
                    ("swap", "id", "actualUs", "earliestUs", "marginUs"))
                    or not s["actualUs"] or (s["swap"], s["id"]) in seen):
                raise ValueError("Invalid or repeated display timestamp")
            seen[s["swap"], s["id"]] = s["actualUs"]
    if len(sources) != 1 or not slots or "pacing" not in document:
        raise ValueError("Missing final Vulkan presentation batch")
    return slots, seen, sources.pop(), errors


def summarize(doc, rows, counts):
    """Match every successful queue call to the expected engine frame and interpolation slot."""
    slots, seen, source, errors = batches(doc, rows)
    expected = [(i, kind) for i, n in enumerate(counts) for kind in ["generated"]*n + ["real"]]
    order, calls, queue, screen = [], [], [], []
    previous, actual, end = None, None, 0
    redraws = displayed = 0
    for serial, item in enumerate(slots, 1):
        if (not isinstance(item, dict) or not all(natural(item.get(k)) for k in
                ("frame", "swap", "id", "startUs", "callUs"))
                or item["frame"] >= len(counts) or item["startUs"] < end
                or item["id"] != serial or not 0 < item["swap"] <= 0xffffffff
                or item.get("result") not in ("ok", "suboptimal")):
            raise ValueError("Invalid, skipped or reordered presentation")
        end = item["startUs"] + item["callUs"]
        stamp = seen.pop((item["swap"], item["id"]), None)
        if item.get("kind") == "redraw":
            redraws += 1
            previous = None
            continue
        order.append((item["frame"], item.get("kind")))
        displayed += stamp is not None
        calls.append(item["callUs"])
        if previous and previous["swap"] == item["swap"]:
            queue.append(item["startUs"] - previous["startUs"])
            if actual and stamp and stamp > actual:
                screen.append(stamp - actual)
        previous, actual = item, stamp
    if order != expected or seen:
        raise ValueError("Unmatched real, generated or displayed frame")
    return dict(source=source, queuePairs=len(queue), queueP95Us=percentile(queue), errors=errors,
                callP95Us=percentile(calls), displayed=displayed, screenPairs=len(screen),
                screenP95Us=percentile(screen), redraws=redraws)


def engine_trace(key, data, metrics):
    """Recompute the full-engine result from the original trace before comparison or export."""
    from profiles import ADAPTIVE, LOW_LATENCY, adaptive_counts, evaluations, fixed_factor, check_timings
    n = evaluations(key)
    factor = fixed_factor(key)
    counts = [0] + [max(0, factor-1)]*(n-1)
    if key == ADAPTIVE:
        counts = adaptive_counts(metrics["factors"], metrics["maximum"])
    doc = json.loads(data)
    if not isinstance(doc, dict) or not isinstance(doc.get("traceEvents"), list):
        raise ValueError("Invalid engine trace")
    rows = [e.get("args") for e in doc["traceEvents"] if isinstance(e, dict) and
            e.get("name") == "trace" and e.get("ph") == "X" and e.get("cat") == "tenon"]
    if len(rows) != n or any(not isinstance(r, dict) or r.get("frame") != i or r.get("backend") != "vulkan"
                             for i, r in enumerate(rows)):
        raise ValueError("Unexpected number or order of Vulkan frames")
    result = dict(pacing=summarize(doc, rows, counts), traceSha256=sha256(data).hexdigest())
    if key in LOW_LATENCY:
        if [r.get("nvPresent") for r in rows] != [1, 2, 3]:
            raise ValueError("Incomplete Reflex IDs in engine trace")
        samples = latency(doc, rows)
        check_timings(samples)
        by_id = {s["id"]: s for s in metrics["nvTiming"]}
        for s in samples:
            if s["id"] in by_id and by_id[s["id"]] != s:
                raise ValueError("Conflicting Reflex timing evidence")
            by_id[s["id"]] = s
        result.update(nvTiming=[by_id[i] for i in sorted(by_id)])
    return result


def latency(doc, rows):
    groups = [r["nvTiming"] for r in [*rows, doc] if "nvTiming" in r]
    if not all(isinstance(items, list) for items in groups):
        raise ValueError("Invalid Reflex timing batch")
    return [s for items in groups for s in items]
