"""Check live player Chrome Trace documents against a static reference frame."""
import json
import os
import subprocess


def check(game, mode, tmp, run, reference):
    report = tmp / "Frames 时间轴" / (mode + ".json")
    png = tmp / ("profiled-" + mode + ".png")
    args = [game, "--renderer", mode, "--headless", "--no-audio", "--width", "384",
            "--rays", "192", "--ticks", "6", "--stride", "1", "--aa", "off",
            "--profile", "--debug", "--trace", report, "--capture", png]
    log = run(*args)
    assert "Tenon profile | 6 frames | scene" in log, log
    assert reference == png.read_bytes()
    original = report.read_bytes()
    data = json.loads(original)
    events = data["traceEvents"]
    assert len(events) == 24 and events[0]["ts"] == 0
    assert all(a["ts"] + a["dur"] <= b["ts"] for a, b in zip(events, events[1:]))
    assert sum(e["dur"] for e in events if e["name"] == "trace") > 0
    for index in range(6):
        group = events[4*index:4*index+4]
        assert [e["name"] for e in group] == ["scene", "bvh", "trace", "hud"]
        for e in group:
            assert e["ph"] == "X" and e["cat"] == "tenon" and e["dur"] >= 0
            assert e["args"]["frame"] == index and e["args"]["stepBudget"] == 1
        info = group[2]["args"]
        assert info["backend"] == ("compute" if mode == "gpu" else "cpu")
        assert (info["width"], info["height"], info["rays"], info["rows"]) == (384, 216, 192, 108)
        assert (info["filmWidth"], info["filmHeight"]) == (384, 216)
        assert info["aa"] == "off" and info["view"] == "beauty"
        assert info["retainedTriangles"] == (info["triangles"] if index else 0)
        assert info["triangles"] >= 12 and info["nodes"] > 0 and info["materials"] >= 2
        assert info["passes"] == 4 and info["pass"] == min(index + 1, 4)
        assert info["cached"] == (index >= 4) and not info["tracking"]
        if mode == "gpu":
            b = info["buffers"]
            assert b["total"] == b["scene"] + b["texture"] + b["film"]
            assert b["total"] >= b["used"] >= b["written"] > 0
            if not index:
                first = b["written"]
            else:
                assert b["written"] < first
        else:
            assert "buffers" not in info
        if mode == "gpu" and "gpuUs" in info:
            device = info["gpuUs"]
            stages = {"resolve"}
            if index < 4:
                stages.add("trace")
            if index < 3:
                stages.add("fill")
            assert set(device) == stages and all(us >= 0 for us in device.values())
            assert "Tenon GPU |" in log
        else:
            assert "gpuUs" not in info
            assert mode == "software" or os.environ.get("TENON_TEST_TIMESTAMPS") != "1"
        assert info["pages"] == info["resident"] == info["pending"] == info["pageBytes"] == 0
    motion = report.with_name("track-" + report.name)
    run(game, "--renderer", mode, "--headless", "--no-audio", "--width", "320",
        "--rays", "160", "--ticks", "17", "--stride", "1", "--demo", "--aa", "taa", "--trace", motion)
    events = json.loads(motion.read_bytes())["traceEvents"]
    moving = [e["args"]["frame"] for e in events if e["name"] == "trace" and e["args"]["tracking"]]
    assert moving == list(range(7, 12))
    # Existing reports and invalid extensions fail before drawing or truncating.
    for target in [report, tmp / "bad.txt"]:
        failed = subprocess.run([game, "--headless", "--trace", target], cwd=tmp,
                                capture_output=True, timeout=20)
        assert failed.returncode != 0
    assert report.read_bytes() == original and not list(report.parent.glob("*.new-*"))
    assert not (tmp / "bad.txt").exists()
