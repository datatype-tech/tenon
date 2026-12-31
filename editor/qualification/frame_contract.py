"""Describe the sampled render and interpolation slots for a separate, instrumented NGX run."""
import re
from profiles import ADAPTIVE, DYNAMIC, LIVE, NGX, adaptive_counts, check_dimensions, evaluations, fixed_factor

PROFILES = tuple(key for key in NGX if fixed_factor(key) or key == ADAPTIVE)
CHANNELS = (*PROFILES, *("live-" + key for key in PROFILES))
SIZE = (1920, 1080)
ARCHIVE_LIMIT = 64 * 1024**2


def interval(key):
    """Keep up to eight Full HD samples, including both real endpoints."""
    key = LIVE.get(key, key)
    if key not in PROFILES:
        raise ValueError("Expected a frame generation profile")
    if key in DYNAMIC:
        return 6
    return 2 if key == ADAPTIVE or fixed_factor(key) > 3 else 1


def describe(key, details):
    """Map interpolation slots to their following frame and keep probe timings out of readback data."""
    stride = interval(key)
    live = key in LIVE
    key = LIVE.get(key, key)
    count = evaluations(key)
    if not isinstance(details, dict) or type(details.get("stride")) is not int or details["stride"] != stride:
        raise ValueError("Invalid archive sampling interval")
    first = details.get("input")
    if not isinstance(first, str) or not re.fullmatch(r"[1-9]\d{0,3}x[1-9]\d{0,3}", first):
        raise ValueError("Missing archive input size")
    w, h = map(int, first.split("x"))
    if not (480 <= w <= SIZE[0] and 270 <= h <= SIZE[1]):
        raise ValueError("Invalid archive input size")
    inputs = [first] * count
    if key in DYNAMIC:
        check_dimensions(key, details)
        inputs = details["inputs"]
    if key == ADAPTIVE:
        slots = adaptive_counts(details.get("factors"), details.get("maximum"))
    else:
        slots = [0] + [fixed_factor(key) - 1] * (count - 1)
    items = []
    for i in [*range(0, count - 1, stride), count - 1]:
        for slot in range(1, slots[i] + 1):
            items.append(dict(file=f"frame_{i:06}.g{slot}.png", index=i, source="generated",
                              slot=slot, slots=slots[i], input=None, ms=None))
        items.append(dict(file=f"frame_{i:06}.png", index=i, source="rendered", input=inputs[i], ms=None))
    return dict(version=1, width=SIZE[0], height=SIZE[1], backend="dlss", orbit=not live and key != "dlss-hud",
                rendered=count, generated=sum(slots), stride=stride, images="rendered-and-generated", items=items)


def validate_archive(key, details):
    """Validate the JSON side of the evidence even when the standalone report has no ZIP file."""
    review = describe(key, details)
    keys = {"sha256", "digests", "stride", "input"}
    if key in LIVE:
        keys.add("traceSha256")
        trace = details.get("traceSha256")
        if not isinstance(trace, str) or not re.fullmatch("[0-9a-f]{64}", trace):
            raise ValueError("Missing secondary Live trace")
        key = LIVE[key]
    if key in DYNAMIC:
        keys.update(("inputs", "minimum", "targetFps"))
    if key == ADAPTIVE:
        keys.update(("factors", "maximum"))
    if set(details) != keys:
        raise ValueError("Invalid archive fields")
    digests = details["digests"]
    if not any("slot" in item for item in review["items"]):
        raise ValueError("No sampled interpolation slot")
    if (not isinstance(digests, list) or len(digests) != len(review["items"]) or
            any(not isinstance(d, str) or not re.fullmatch("[0-9a-f]{64}", d)
                for d in [details["sha256"], *digests])):
        raise ValueError("Incomplete archive digest list")
    return review
