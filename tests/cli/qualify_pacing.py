"""Synthetic presentation timelines. These samples never certify a hardware result."""
from copy import deepcopy
from hashlib import sha256
import json

import pacing
from profiles import ADAPTIVE, LOW_LATENCY, adaptive_counts, evaluations, fixed_factor


def counts(key, metrics):
    if key == ADAPTIVE:
        return adaptive_counts(metrics["factors"], metrics["maximum"])
    return [0] + [max(0, fixed_factor(key)-1)]*(evaluations(key)-1)


def fixture(key, metrics, events=None, source="google"):
    """Put all actual timestamps in the last batch, in reverse delivery order."""
    items, reports = [], []
    sequence = counts(key, metrics)
    if events is None:
        events = [dict(name="trace", cat="tenon", ph="X", args=dict(frame=i, backend="vulkan"))
                  for i in range(len(sequence))]
    for frame, generated in enumerate(sequence):
        if key in LOW_LATENCY:
            events[frame]["args"]["nvPresent"] = frame + 1
        for kind in ["generated"]*generated + ["real"]:
            serial = len(items)+1
            items.append(dict(swap=1, id=serial, frame=frame, kind=kind, result="ok",
                              startUs=8400*serial, callUs=234+serial))
            if source == "google":
                reports.append(dict(swap=1, id=serial, actualUs=8420*serial, earliestUs=8420*serial-5,
                                    marginUs=237))
    batch = dict(source=source, errors=0, lost=0)
    events[1]["args"]["pacing"] = dict(batch, presents=items[:1], display=[])
    return dict(traceEvents=events, pacing=dict(batch, presents=items[1:], display=reports[::-1]))


def full(key, metrics, rejects, check_pass, matrix):
    if not metrics.get("presentation"):
        return
    doc = fixture(key, metrics)
    raw = json.dumps(doc).encode()
    sample = dict(metrics, **pacing.engine_trace(key, raw, metrics))
    assert sample["traceSha256"] == sha256(raw).hexdigest()
    check_pass(key, sample, "")
    assert sample["pacing"]["screenP95Us"] == 8420
    matrix.append([key, sample, True])
    for patch in (dict(queuePairs=metrics["presented"]), dict(screenP95Us=False), dict(errors=-1),
                  dict(source="queue"), dict(displayed=0), dict(callP95Us=1.5), dict(extra=123)):
        bad = dict(sample, pacing=dict(sample["pacing"], **patch))
        rejects(check_pass, key, bad, "")
        matrix.append([key, bad, False])
    for patch in [dict(lost=1), dict(display=[doc["pacing"]["display"][0]] * 2),
                  dict(presents=[]), dict(display=[dict(id=1)]), dict(source="queue")]:
        alt = dict(doc, pacing=dict(doc["pacing"], **patch))
        rejects(pacing.engine_trace, key, json.dumps(alt), metrics)
    for patch in [dict(frame=0), dict(id=1), dict(result="timeout"), dict(startUs=1), dict(swap=2)]:
        alt = deepcopy(doc)
        alt["pacing"]["presents"][0].update(patch)
        rejects(pacing.engine_trace, key, json.dumps(alt), metrics)
    fallback = fixture(key, metrics, source="queue")
    cpu = pacing.engine_trace(key, json.dumps(fallback).encode(), metrics)
    assert cpu["pacing"]["screenP95Us"] is None and cpu["pacing"]["queueP95Us"] == 8400


def client(key, events, log, metrics, inspect):
    """The Live client can receive the first valid Reflex timing when closing the trace."""
    doc = fixture(key, metrics, deepcopy(events))
    if key in LOW_LATENCY:
        doc["nvTiming"] = doc["traceEvents"][2]["args"].pop("nvTiming")
    result = inspect(key, json.dumps(doc), log)
    assert result.pop("pacing")["displayed"] == metrics["presented"]
    assert all(metrics[k] == v for k, v in result.items())
