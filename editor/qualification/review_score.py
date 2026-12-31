"""Measure rendered frames and intermediate slots using the same grid as the editor."""
import ctypes as ct
import math
from pathlib import Path

import review_input


class Result(ct.Structure):
    _fields_ = [(k, ct.c_double) for k in ("mae", "mse", "temporal", "changed", "ssim", "block_mae", "block_ssim")]
    _fields_ += [(k, ct.c_int32) for k in ("peak", "x", "y")]


def scorer(engine, width, height, region):
    lib = ct.CDLL(str(Path(engine).resolve().parent.parent / "lib/libtenon_native.so"))
    measure = lib.tenon_score_png
    size = ct.c_int32
    measure.restype = size
    measure.argtypes = [ct.c_char_p, size, ct.c_char_p, size, size, size, ct.POINTER(size),
                        ct.POINTER(ct.c_int16), size, ct.POINTER(Result)]
    x, y, w, h = region
    if not (x >= 0 and y >= 0 and w >= 1 and h >= 1 and x+w <= width and y+h <= height):
        raise ValueError("Expected a non-empty --region inside the frame")
    rect = (size*4)(*region)
    history = (ct.c_int16*(w*h*3))()

    def compare(a, b, continuous):
        result = Result()
        if not measure(a, len(a), b, len(b), width, height, rect, history, len(history), ct.byref(result)):
            raise ValueError("Unable to decode frame pair")
        block = dict(x=result.x, y=result.y, w=min(8, x+w-result.x), h=min(8, y+h-result.y),
                     mae=result.block_mae, ssim=result.block_ssim)
        return dict(mae=result.mae, peak=result.peak, changed=result.changed, mse=result.mse,
                    psnr=psnr(result.mse), temporal=result.temporal if continuous else None,
                    ssim=result.ssim, worstBlock=block)

    return compare


def psnr(mse):
    return 10*math.log10(65025/mse) if mse else None


def adjacent(a, b):
    if a is None:
        return False
    if b["index"] == a["index"]:
        return a["slot"] > 0 and (b["slot"] == a["slot"]+1 if b["slot"] else a["slot"] == a["slots"])
    return b["index"] == a["index"]+1 and a["slot"] == 0 and b["slot"] <= 1


def identity(item):
    return {key: item.get(key, 0) for key in ("index", "slot", "slots")}


def key(row, scale=0):
    """Use an exact integer time grid. A fractional slot has no dense reference."""
    index, slot, slots = row["index"], row.get("slot", 0), row.get("slots", 0)
    if not scale:
        return index, slot, slots
    if not slot:
        return index*scale, 0, 0
    phase, remainder = divmod(slot*scale, slots+1)
    return None if remainder else ((index-1)*scale+phase, 0, 0)


def summary(rows):
    if not rows:
        return None

    def mean(field):
        return sum(r[field] for r in rows)/len(rows)

    changes = [r["temporal"] for r in rows if r["temporal"] is not None]
    local = max(rows, key=lambda row: row["worstBlock"]["mae"])
    return dict(pairs=len(rows), mae=mean("mae"), ssim=mean("ssim"), psnr=psnr(mean("mse")),
                changed=mean("changed"), peak=max(r["peak"] for r in rows),
                temporal=sum(changes)/len(changes) if changes else None, transitions=len(changes),
                worst=max(rows, key=lambda row: row["mae"])["position"],
                worstBlock=dict(local["worstBlock"], position=local["position"]))


def analyze(args):
    view, images, digest = review_input.read(args.current)
    base, originals, source = review_input.read(args.reference)
    width, height = view["width"], view["height"]
    if width != base["width"] or height != base["height"]:
        raise ValueError("Frame dimensions differ")
    rate = args.scale
    grid = base.get("grid")
    if grid:
        if digest != grid["source"] or rate not in (None, grid["scale"]):
            raise ValueError("Reference belongs to a different frame ZIP or sampling interval")
        rate = grid["scale"]
        if grid["channel"] == "game" and (view.get("demoStep") != rate or view["backend"] != "dlss" or "grid" in view):
            raise ValueError("Reference requires the original game recording at the same simulation step")
        expected = [key(item, rate) for item in view["items"]]
        if expected != [key(item) for item in base["items"]] or view["orbit"] != base["orbit"]:
            raise ValueError("Candidate and reference time grids differ")
    uniform = "demoStep" not in view and "demoStep" not in base
    if uniform and rate is None and view.get("samplingHz") and base.get("samplingHz") and view["orbit"] == base["orbit"]:
        multiple, remainder = divmod(base["samplingHz"], view["samplingHz"])
        if not remainder and 2 <= multiple <= 6:
            rate = multiple
    factor = rate if rate and rate > 1 else 0
    area = args.region or (0, 0, width, height)
    compare = scorer(args.engine, width, height, area)
    lookup = {key(item): item for item in base["items"]}
    rows, missed, last = [], [], None
    for position, item in enumerate(view["items"]):
        sample = identity(item)
        match = lookup.get(key(item, factor))
        if match is None:
            missed.append(sample)
            last = None
            continue
        values = compare(images[item["file"]], originals[match["file"]], adjacent(last, sample))
        rows.append(dict(position=position, current=sample, reference=identity(match), **values))
        last = sample
    return dict(version=1, width=width, height=height, region=dict(zip(("x", "y", "w", "h"), area)),
                similarity=dict(method="SSIM", window=8, stride=8, weights="uniform", channel="Y709",
                                covariance="population", edge="partial", k1=.01, k2=.03),
                alignment="dense-rendered" if factor else "same-phase", scale=factor or None,
                current=view["backend"], reference=base["backend"],
                sha256={"current": digest, "reference": source}, summary=summary(rows),
                rendered=summary([r for r in rows if not r["current"]["slot"]]),
                generated=summary([r for r in rows if r["current"]["slot"]]), rows=rows, skipped=missed)
