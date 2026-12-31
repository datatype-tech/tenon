"""Offline parser fixtures. A successful parse makes no claim about installed hardware."""
from pathlib import Path
from unittest.mock import patch
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "editor"))
from ide.ngx_diagnostics import capabilities, evaluations, inventory, startup
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'editor/qualification'))
import live_checks
import ngx_checks


def reject(check, *args):
    try:
        check(*args)
    except ValueError:
        return
    raise AssertionError("Accepted inconsistent diagnostics")


signals = [
    "Tenon NGX: capability=sr available=1 update=0 minimum=570.12 init=0x00000001 query=0x00000000",
    "Tenon NGX: capability=rr available=0 update=1 minimum=580.07 init=0xbad0000c query=0x00000000",
    "Tenon NGX: capability=fg available=-1 update=-1 minimum=0.00 init=0x00000000 query=0xbad00005"]
observed = capabilities("\r\n".join(signals))
assert observed["sr"]["available"] and observed["sr"]["needsDriverUpdate"] is False
assert observed["rr"] == dict(available=False, needsDriverUpdate=True, minimumDriver="580.07",
                              initialization="0xbad0000c", queryError=None)
assert observed["fg"] == dict(available=None, needsDriverUpdate=None, minimumDriver=None,
                              initialization=None, queryError="0xbad00005")
for invalid in ["old module without capability records", signals[2] + " /tmp/name",
                signals[0].replace("570", "9999999999"), "prefix " + signals[1]]:
    assert not capabilities(invalid)
assert capabilities(signals[1] + "\n" + signals[0].replace("sr", "rr"))["rr"]["available"]

stats = ["Tenon NGX: vram=sr allocated=8589934609 query=0x00000000",
         "Tenon NGX: vram=fg estimated=45678123 query=0x00000000",
         "Tenon NGX: vram=rr allocated=unknown query=0xbad0000c"]
seen = [signals[0].replace("sr", key) for key in ("sr", "fg", "rr")]
complete = capabilities("\r\n".join(seen + stats))
assert complete["sr"]["memory"] == dict(kind="allocated", bytes=8589934609, queryError=None)
assert complete["fg"]["memory"] == dict(kind="estimated", bytes=45678123, queryError=None)
assert complete["rr"]["memory"] == dict(kind="allocated", bytes=None, queryError="0xbad0000c")
assert "memory" not in capabilities("\n".join([seen[0], stats[0], seen[0]]))["sr"]
assert "memory" not in capabilities(signals[1] + "\n" + stats[2])["rr"]
assert not capabilities("\n".join(stats))
for invalid in [stats[0].replace("allocated", "estimated"), stats[1].replace("estimated", "allocated"),
                stats[2].replace("unknown", "0"), stats[0].replace("8589934609", "unknown"),
                stats[0].replace("8589934609", "9007199254740992"), stats[1] + " /home/user"]:
    assert not any("memory" in v for v in capabilities("\n".join(seen + [invalid])).values())
assert capabilities(seen[0] + "\n" + stats[0].replace("8589934609", "0"))["sr"]["memory"]["bytes"] == 0

# A long device log must not hide an early driver failure from either report.
blocked = signals[1] + "\n" + "unavailable\n" * 100
with patch("ngx_checks.run", return_value=(77, blocked)):
    engine = ngx_checks.probe("dlss-rr", "test", [], Path("."))
with patch("live_checks.run", return_value=(77, blocked)):
    game = live_checks.probe("test", "linux", "live-dlss-rr", "dlss-rr", {}, Path("."))
for result in (engine, game):
    assert result["status"] == "blocked" and "580.07" not in result["detail"]
    assert result["metrics"] == {"ngxCapabilities": {"rr": observed["rr"]}}

listing = inventory("NGX module detected\n[0] cpu | vendor 0x10005 | software | Vulkan 1.3.250\n"
                    "[3] discrete | vendor 0x10de | external | Vulkan 1.4.0")
assert listing["provider"] == "module"
assert [d["id"] for d in listing["devices"] if d["nvidia"]] == [3]
assert not inventory("DLSS provider unavailable")["ngx"]
assert inventory("NGX compiled")["provider"] == "linked"

config = {"dlss_mode": "quality", "ray_reconstruction": True, "dlss_target": 60,
          "frame_generation": 3, "reflex": "boost"}
output = "1920x1080"
command = config, True, output
setup = """Tenon NGX: input range 960x540..1280x720 target=60
Tenon NGX: DLSS + RR 1280x720 -> 1920x1080 mode=quality
"""
probe = setup + "Tenon | NGX startup OK | quality | RR on | FG 3 | 1280x720 -> 1920x1080\n"
result = startup(probe, *command)
assert result["minimum"] == "960x540" and result["rr"] and "evaluated" not in result
for token in ("startup OK", "mode=quality", "RR on", "FG 3", " + RR", "target=60", "1280x720", "1920x1080"):
    reject(startup, probe.replace(token, "missing", 1), *command)
reject(startup, probe + setup, *command)
reject(startup, probe, config, False, output)

inputs = ["1280x720", "1120x630", "960x540"]
real = "Tenon Vulkan swapchain: presented real\n"
middle = "Tenon Vulkan swapchain: presented intermediate\n"
run = setup + "NV low latency boost\n"
for i, size in enumerate(inputs):
    run += f"Tenon NGX: evaluated {size} -> {output} reset={int(i == 0)}\n"
    run += f"Tenon NGX: generated={2 if i else 0} reset={int(i == 0)}\n"
    run += middle * (2 if i else 0) + real
    run += f"Tenon NV latency: presented frame={i+1}\n"
result = evaluations(run, *command, inputs)
assert result["generatedByFrame"] == [0, 2, 2]
assert result["markers"] == 3 and result["generated"] == 4 and result["presented"] == 7
assert result["smallest"] == inputs[-1] and result["resets"] == 1
for needle, wrong in [("evaluated", ""), ("1120x630", "1111x630"), ("1920x1080 reset", "100x100 reset"),
                      ("reset=1", "reset=0"), ("generated=0 reset=1", "generated=0 reset=0"),
                      ("generated=2", "generated=6"), (middle + real, real + middle), (middle, ""),
                      ("frame=2", "frame=1"), ("latency boost", "latency on"), ("960x540..", "1024x576..")]:
    assert needle in run, needle
    reject(evaluations, run.replace(needle, wrong, 1), *command, inputs)
reject(evaluations, run, *command, inputs[:-1])
reject(startup, probe + run[len(setup):], *command)
auto = dict(config, frame_generation="auto")
run = run.replace("generated=0 reset=1", "adaptive factor=3 hz=144\nTenon NGX: generated=0 reset=1")
run = run.replace("generated=2", "adaptive factor=3 hz=144\nTenon NGX: generated=2")
assert evaluations(run, auto, True, output, inputs)["generated"] == 4
reject(evaluations, run.replace("factor=3", "factor=2"), auto, True, output, inputs)

dlaa = """Tenon NGX: DLAA 1920x1080 -> 1920x1080 mode=dlaa
Tenon | NGX startup OK | dlaa | RR off | FG 0 | 1920x1080 -> 1920x1080
"""
graph = {"dlss_mode": "dlaa", "dlss_target": 60, "frame_generation": 2}
assert startup(dlaa, graph, False, output)["target"] == 0
reject(startup, dlaa.replace("1920x1080 ->", "960x540 ->"), graph, False, output)
print("NGX editor diagnostics · startup, SR, RR, DLAA, dynamic input, 3x, adaptive, Reflex")
