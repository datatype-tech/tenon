"""Verify a fresh scene per preview while retaining only the Vulkan device and pipelines."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from common import EXE
from ide_host import live
from mipstream import gradient

API = "/editor/api/native"


def check(root, backend):
    project = root / "Garden"
    subprocess.run([EXE, "init", project], check=True, timeout=30)
    level = project / "assets/Garden.tnm"
    level.parent.mkdir(exist_ok=True)
    base = "level Garden { entity Lens { type=camera; pos=0,0.2,4; target=0,0,0; } }"
    level.write_text(base)
    (level.parent / "Tile.png").write_bytes(gradient())
    cube = base[:-1] + ' entity Paint { type=box; size=2,2,1; albedo_map="Tile.png"; } }'
    ball = base[:-1] + " entity Paint { type=sphere; color=0.85,0.1,0.15; } }"
    style = {"version": 1, "aa": "taa", "filmic": True}
    opts = dict(action="render", path="assets/Garden.tnm", text=cube, width=320, frames=1,
                backend=backend, graphics=json.dumps(style), token="render-pipelines-012345")

    with live("editor", project) as request:
        def draw(warm, **custom):
            t = time.monotonic()
            result = request(API, {**opts, **custom}, timeout=250)
            elapsed = time.monotonic()-t
            if result["status"] == "unavailable":
                if warm:
                    raise AssertionError(result)
                raise SystemExit(77)
            assert result["status"] == "complete", result["status"]
            events = [e["args"] for e in result["trace"]["traceEvents"] if e["name"] == "trace"]
            assert len(events) == custom.get("frames", opts["frames"])
            assert result["pipelinesReused"] == warm, result["log"]
            assert ("pipelines" in events[0]) != warm
            print(backend, "retained" if warm else "new", round(1000*elapsed, 2), "ms")
            return result["image"]

        first = draw(False)
        second = draw(True, text=ball)
        assert first != second and draw(True) == first
        mono = json.dumps(dict(style, filter="mono", strength=100))
        assert draw(True, text=ball, graphics=mono) != second
        assert draw(True, text=ball) == second
        assert request(API, dict(opts, text="level Broken {"), status=400)["error"]
        assert draw(False) == first
        assert draw(False, frames=3)
        token = "render-cancel-012345"
        with ThreadPoolExecutor(max_workers=1) as pool:
            long = pool.submit(request, API, dict(opts, token=token, frames=120, width=960))
            for _ in range(120):
                time.sleep(.025)
                if request(API, {"action": "cancel", "token": token})["cancelled"]:
                    break
            assert long.result(timeout=10)["status"] == "cancelled"
        assert draw(False, text=ball) == second
    assert level.read_text() == base


with tempfile.TemporaryDirectory(prefix="tenon-warm-") as tmp:
    check(Path(tmp), sys.argv[2])
