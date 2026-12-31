"""Read actual queue timestamps from a two-tile film, including the final presented frame."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "portable"))
import display_trace


def capture(root, backend, window):
    path = root / "trace.json"
    mode = ["--window", "--present", "vulkan", "--reflex", "off"] if window else ["--headless"]
    args = [sys.argv[1], "render", "--backend", backend, "--trace", path, "--width", "521",
            "--height", "40", "--spp", "2", "--bounces", "1", "--frames", "3", "--denoise",
            "-o", root / "frame.png", *mode]
    run = subprocess.run(args, timeout=90)
    if run.returncode == 77:
        raise SystemExit(77)
    run.check_returncode()
    doc = json.loads(path.read_bytes())
    trace, display, invocations = {}, [], {}
    for event in doc["traceEvents"]:
        if event.get("cat") != "tenon":
            continue
        fields = event["args"]
        assert "nvPresent" not in fields and "nvTiming" not in fields
        if event["name"] == "trace":
            trace[fields["frame"]] = fields.get("gpuUs")
            if backend == "vulkan":
                geo = fields["geometry"]
                assert geo["instances"] == geo["built"] + geo["reused"] > 0
                assert geo["builtFaces"] + geo["reusedFaces"] == fields["triangles"]
                assert not geo["refit"] or (not geo["grouped"] and geo["instances"] == 1)
                assert geo["evicted"] >= 0 and geo["inactiveBytes"] >= 0
                if not fields["frame"]:
                    assert geo["built"] and not geo["retainedTop"]
                if geo["retainedTop"]:
                    assert not geo["built"]
            else:
                assert "geometry" not in fields
            if "gpuInvocations" in fields:
                invocations[fields["frame"]] = fields["gpuInvocations"]
        if "displayGpu" in fields:
            display.append(fields["displayGpu"])
    if "displayGpu" in doc:
        display.append(doc["displayGpu"])
    assert list(trace) == [0, 1, 2], trace
    display_trace.sequence(doc, [0] * len(trace) if window else [])
    startup = [e["args"]["pipelines"] for e in doc["traceEvents"] if "pipelines" in e.get("args", {})]
    assert len(startup) == 1, startup
    info = startup[0]
    assert info["created"] == 2 and 0 <= info["valid"] <= 2 and info["loaded"] >= 0
    if info["valid"]:
        assert 0 <= info["hits"] <= info["valid"] and info["ns"] >= 0
    else:
        assert "hits" not in info and "ns" not in info
    print("Vulkan startup", info)
    if invocations:
        assert invocations.keys() == trace.keys()
        for sample in invocations.values():
            assert set(sample) == ({"compute", "filter"} if backend == "compute" else {"filter"})
            assert all(type(v) is int and v >= 0 for v in sample.values())
        print("Pipeline statistics", invocations)
    if not any(trace.values()) and not display:
        print("Vulkan timestamps unavailable on this queue")
        raise SystemExit(77)
    for index, times in trace.items():
        assert times and times["tiles"] == times["batches"] == 2
        assert times["filmReadBytes"] == 521 * 40 * (64 + 16)
        assert "inputUploadBytes" not in times
        assert all(type(times[key]) is int and times[key] >= 0 for key in ("trace", "filter"))
        assert "sr" not in times and "rr" not in times
        if backend == "vulkan" and index == 0:
            assert times["build"] >= 0
    if window:
        assert [r["frame"] for r in display] == list(trace), display
        for phase in display:
            blit = phase["gpuUs"]
            assert blit["blits"] == 1 and blit["blit"] >= 0
    else:
        assert not display
    print("GPU µs", trace, display)


with tempfile.TemporaryDirectory(prefix="tenon-profile-") as temp:
    capture(Path(temp), sys.argv[2], sys.argv[3] == "window")
