"""Match real, generated and skipped slots across asynchronously written trace batches."""


def timeline(doc):
    records = [e["args"] for e in doc["traceEvents"] if e.get("cat") == "tenon"]
    batches = [item["pacing"] for item in records + [doc] if "pacing" in item]
    if not batches:
        return []
    assert "pacing" in doc, "missing tail batch"
    slots, stamps, seen = [], [], set()
    for batch in batches:
        assert batch["source"] in {"queue", "google"} and not batch["lost"]
        if batch["source"] == "queue":
            assert not batch["display"] and not batch["errors"]
        for p in batch["presents"]:
            assert p["kind"] in {"real", "generated", "redraw"}
            assert p["id"] == len(slots) + 1
            if p["result"] in {"skipped", "timeout"}:
                assert "startUs" not in p and "callUs" not in p
            else:
                assert p["result"] in {"ok", "suboptimal", "stale"}
                assert p["startUs"] >= 0 and p["callUs"] >= 0
                stamps.extend([p["startUs"], p["startUs"] + p["callUs"]])
            slots.append(p)
        for sample in batch["display"]:
            key = sample["swap"], sample["id"]
            assert key not in seen and sample["actualUs"] > 0
            seen.add(key)
    assert stamps == sorted(stamps)
    assert seen.issubset({(p["swap"], p["id"]) for p in slots})
    return slots


def sequence(doc, generated):
    """A list of zeroes requests ordinary queue presentation with no interpolated images."""
    slots = timeline(doc)
    expected = []
    for frame, count in enumerate(generated):
        expected.extend([(frame, "generated")] * count)
        expected.append((frame, "real"))
    observed = [(p["frame"], p["kind"]) for p in slots if p["kind"] != "redraw"]
    assert observed == expected, (observed, expected)
    assert all(p["result"] in {"ok", "suboptimal"} for p in slots)
    print("Vulkan submissions", len(slots), "generated", sum(generated), flush=True)
