"""Under one-page pressure an occluded wall must yield to the sampled mip."""
import json
import shutil
import subprocess

from common import check, EXE, run
from mipstream import gradient


def render(root, backend):
    ramp = root / "ramp.png"
    ramp.write_bytes(gradient())
    subprocess.run([EXE, "mipmap", ramp, "--space", "srgb", "--tiles", "-o", root / "front.tvt"],
                   check=True, timeout=60)
    shutil.copyfile(root / "front.tvt", root / "back.tvt")
    scene = root / "Page.tnm"

    def draw(feedback, size, frames, pixels=512, expect=0):
        name = f"page-{feedback}-{size}-{pixels}"
        trace, out = root / (name+".json"), root / (name+".pfm")
        scene.write_text(f"""level Page {{
            entity Camera {{ type=camera; pos=0.15,-0.2,0.8; target=0.15,-0.2,0; fov=6; }}
            entity Sun {{ type=sun; direction=0,-0.6,-1; color=1.8,1.55,1.32; }}
            entity Back {{ type=box; pos=0,0,-1; size=3,3,0.1; scale=1; color=1,1,1;
                albedo_map="back.tvt"; mip_pixels=8192; mip_kib={size}; mip_blocks=64;
                mip_feedback={feedback}; }}
            entity Front {{ type=box; size=3,3,0.1; scale=1; color=1,1,1;
                albedo_map="front.tvt"; emissive_map="front.tvt"; alpha=mask; cutoff=0.1;
                mip_pixels={pixels}; mip_feedback={feedback}; }}
        }}""")
        log = run("--scene", scene, "--width", 161, "--height", 91, "--bounces", 0,
                  "--spp", 1, "--frames", frames, "--no-denoise", "--trace", trace, "-o", out,
                  backend=backend, allow_skip=True, expect=expect)
        if expect:
            return log
        data = json.loads(trace.read_bytes())["traceEvents"]
        marks = [e["args"]["mips"] for e in data if e["name"] == "trace"]
        return out.read_bytes(), marks

    full, _ = draw(0, 1024, 3)
    old, original = draw(0, 24, 3)
    actual, samples = draw(1, 24, 3)
    print(backend, samples)
    assert full != old and full == actual
    assert all(not m["feedbackBytes"] and not m["sampled"] for m in original)
    assert all(m["feedbackBytes"] == 8 and m["tableBytes"] == 208 for m in samples)
    assert all(m["bytes"] <= 24*1024 and m["spent"] <= 64 for m in samples)
    assert [m["sampled"] for m in samples] == [0, 1, 1]
    assert [m["prioritized"] for m in samples] == [0, 1, 1]
    assert samples[-1]["coverage"]["maps"][1]["runs"].startswith("1r")
    assert samples[-1]["spent"] == 0
    coarse, locked = draw(1, 24, 3, 0)
    fixed, _ = draw(0, 24, 3, 0)
    assert coarse == fixed and locked[-1]["sampled"] and not locked[-1]["prioritized"]
    if backend == "cpu":
        for bad in ("-1", "0.5", "2", "nan"):
            assert "mip_feedback" in draw(bad, 24, 1, expect=2)


check({"feedback": lambda root: render(root, "cpu"),
       "feedback_vk": lambda root: render(root, "vulkan"),
       "feedback_compute": lambda root: render(root, "compute")})
