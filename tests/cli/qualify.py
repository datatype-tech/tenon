"""A missing adapter, emulation or timed-out evaluation cannot clear a release gate."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

EXE = Path(sys.argv[1]).resolve()
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "editor/qualification"))
from qualify import read, validate
from ngx_checks import inspect_trace
import qualify_pacing
from rules import ADAPTIVE, DYNAMIC, LOW_LATENCY, NGX, RR, check_pass, fixed_factor, evaluations


def run(*args, code=0):
    p = subprocess.run([EXE, "qualify", *args], text=True, capture_output=True,
                       env=dict(os.environ, VK_DRIVER_FILES="/missing-vulkan-icd"))
    assert p.returncode == code, (p.returncode, p.stdout, p.stderr)


def rejects(fn, *args):
    try:
        fn(*args)
    except ValueError:
        return
    raise AssertionError("Accepted invalid or incomplete evidence")


def trace_checks():
    """Exercise the parser in isolation. These strings never enter an actual device record."""
    matrix = []
    for key, mode in NGX.items():
        multiplier = fixed_factor(key)
        size = "1920x1080" if mode == "dlaa" else "1279x720"
        label = ("DLAA" if mode == "dlaa" else "DLSS") + (" + RR" if key in RR else "")
        window = multiplier or key in LOW_LATENCY or key == ADAPTIVE
        lines = [f"Tenon NGX: {label} {size} -> 1920x1080 mode={mode}"]
        if window:
            level = "boost" if key == "reflex-boost" else "on"
            lines.append("Tenon Vulkan presentation: 1920x1080, NV low latency " + level)
        if key == ADAPTIVE:
            lines.append("Tenon NGX: adaptive range=1..5 target=240")
        if key in DYNAMIC:
            lines.append(f"Tenon NGX: input range 640x360..{size} target=1000")
        for i in range(evaluations(key)):
            if key in DYNAMIC:
                size = ["1279x720", "1199x674", "1119x629"][i // 6]
            reset = int(i == 0)
            lines.append(f"Tenon NGX: evaluated {size} -> 1920x1080 reset={reset}")
            if key == "dlss-hud":
                lines.append(f"Tenon Vulkan HUD: draws=82 uploaded={0 if i else 99084} alpha=1")
                lines.append(f"Tenon NGX: device HUD serial={i + 1} alpha=1")
            factor = multiplier
            if key == ADAPTIVE:
                factor = [2, 3, 5][i]
                lines.append(f"Tenon NGX: adaptive factor={factor} hz=240")
            if factor:
                count = 0 if reset else factor - 1
                lines += ["Tenon Vulkan swapchain: presented intermediate"] * count
                lines.append(f"Tenon NGX: generated={count} reset={reset}")
            if key in LOW_LATENCY:
                lines.append(f"Tenon NV latency: presented frame={i + 1}")
            if window:
                lines.append("Tenon Vulkan swapchain: presented real")
        log = "\n".join(lines)
        if key in LOW_LATENCY:
            sample = dict(id=1, simUs=200, gpuUs=20, submitUs=5, inputToGpuUs=450)
            include = lambda x: log + "\nTenon NV timing: " + json.dumps(x)
            for wrong in ([sample, sample], [dict(sample, id=4)], [dict(sample, id=0)],
                          [dict(sample, gpuUs=-1)], [dict(sample, inputToGpuUs=5)],
                          [dict(sample, gpuUs=True)], [dict(sample, simUs=1.5)], [{}], None):
                rejects(inspect_trace, key, mode, include(wrong), multiplier)
            empty = inspect_trace(key, mode, log, multiplier)
            assert empty["nvTiming"] == []
            if key == "reflex-boost":
                rejects(check_pass, key, dict(empty, sha256="1" * 64), "")
            else:
                check_pass(key, dict(empty, sha256="1" * 64), "")
            log = include([sample])
            lines = log.splitlines()
        if key == ADAPTIVE:
            silent = log.replace("factor=3 ", "factor=1 ").replace("generated=2 reset=0\n", "")
            silent = silent.replace("generated=4 reset=0", "generated=0 reset=1")
            silent = silent.replace("Tenon Vulkan swapchain: presented intermediate\n", "")
            idle = inspect_trace(key, mode, silent, multiplier)
            assert idle["generated"] == 0 and idle["presented"] == 3
            check_pass(key, dict(idle, sha256="1" * 64), "")
            rejects(inspect_trace, key, mode, log.replace("factor=5", "factor=6"), multiplier)
        if key == "dlss-hud":
            for bad in ("serial=3", "alpha=1", "uploaded=99084", "draws=82"):
                rejects(inspect_trace, key, mode, log.replace(bad, bad.split("=")[0] + "=0"), multiplier)
        parsed = inspect_trace(key, mode, log, multiplier)
        metrics = dict(parsed, sha256="1" * 64)
        check_pass(key, metrics, "")
        matrix.append([key, metrics, True])
        qualify_pacing.full(key, metrics, rejects, check_pass, matrix)
        if key in DYNAMIC:
            initial = metrics["input"]
            for corrupted in ([initial] * 14, [initial] * 5 + ["1119x629"] * 9,
                              [initial] * 6 + ["624x351"] * 8, [initial] * 6 + ["900x800"] * 8,
                              [initial] * 6 + ["invalid"] * 8, [initial] * 15):
                bad = dict(metrics, inputs=corrupted)
                rejects(check_pass, key, bad, "")
                matrix.append([key, bad, False])
        for name in metrics:
            partial = metrics.copy()
            del partial[name]
            if (key, name) not in {("dlss", "mode"), ("reflex", "nvTiming")}:
                rejects(check_pass, key, partial, "")
                if name != "sha256":
                    matrix.append([key, partial, False])
        for i in range(len(lines)):
            if not lines[i].startswith("Tenon NV timing: "):
                rejects(inspect_trace, key, mode, "\n".join(lines[:i] + lines[i+1:]), multiplier)
        for key1, key2 in (("reset=0", "reset=1"), ("mode=", "invalid="),
                           ("1920x1080", "1680x900"), ("evaluated", "planned")):
            rejects(inspect_trace, key, mode, log.replace(key1, key2, 1), multiplier)

    if shutil.which("node"):
        subprocess.run(["node", ROOT / "tests/portable/ngx_matrix.mjs"], check=True,
                       input=json.dumps(matrix), text=True, timeout=30)


trace_checks()
with tempfile.TemporaryDirectory(prefix="Tenon check ") as folder:
    root = Path(folder)
    native = root/"local.json"
    run("run", "--build", "candidate", "--require", "cpu", "--require", "rtx", "-o", native, code=77)
    data = read(native)
    flags = {t["id"]:t["status"] for t in data["tests"]}
    assert flags["dlss"] == flags["rtx"] == "blocked" and flags["cpu"] == "pass"
    suite = root/"profiles.json"
    run("run", "--dlss-suite", "--require", "dlss-rr", "--require", "reflex", "-o", suite, code=77)
    profiles = {row["id"]: row["status"] for row in read(suite)["tests"]}
    assert all(profiles[key] == "blocked" for key in NGX)
    subset = root/"one.json"
    run("run", "--require", "dlss-fg3", "-o", subset, code=77)
    assert {t["id"] for t in read(subset)["tests"]} & NGX.keys() == {"dlss", "dlss-fg3"}
    run("run", "-o", native, code=2)
    run("run", "--full-hd", "-o", root/"no-client.json", code=2)
    run("kit", "--full-hd", "-o", root/"no-client.zip", code=2)
    stage = root/"Evidence"
    run("run", "--evidence", "--require", "rtx", "-o", stage, code=77)
    assert read(stage/"record.json")["clientProfile"] == "quick"
    run("run", "--evidence", "-o", stage, code=2)
    run("compare", stage, "--reference", stage, "-o", root/"absent.html", code=1)
    assert not (root/"absent.html").exists()
    try:
        validate(dict(data,clientProfile="ultra"))
        raise AssertionError("Accepted an unknown capture profile")
    except ValueError:
        pass
    row = {"id":"android", "status":"pass", "metrics":{"completed":12, "automated":True,
           "adapter":"device", "confirmed":True, "switched":True, "distance":86, "ready":True, "renderer":"webgpu"},
           "detail":"</script><aside><b>device</b></aside>"}
    web = dict(data, tests=[row], system="Android · test")
    for bad in (row, dict(row, id="dlss"), dict(row, id="linux-gpu")):
        try:
            validate(dict(web, tests=[bad]))
            raise AssertionError("Accepted incomplete evidence")
        except ValueError:
            pass
    for bad in ("linux", "windows", "windows-gpu", "emulated", "emulated-gpu", "cpu", "rtx", "dlss"):
        fake = dict(row, id=bad, metrics={"frames":4, "deviceType":2, "computeVerified":True,
                                         "evaluations":3, "resets":1})
        try:
            validate(dict(data, tests=[fake]))
            raise AssertionError("Accepted missing trace, capture or prerequisite: " + bad)
        except ValueError:
            pass
    row["status"]="blocked"
    phone = root/"phone.json"
    phone.write_text(json.dumps(web))
    out = root/"report.html"
    run("report", native, phone, "--require", "android", "-o", out, code=77)
    html = out.read_text()
    assert "</script><aside>" not in html and "candidate" in html and "sha256-" in html
    run("report", native, "--require", "cpu", "-o", root/"passed.html")
    row["status"]="fail"
    phone.write_text(json.dumps(web))
    run("report", phone, "-o", root/"failed.html", code=1)
    broken = root / "game.exe"
    broken.write_bytes(b"MZ")
    run("kit", "--client", broken, "-o", root/"tools.zip", code=1)
    run("kit", "--build", "qa", "-o", root/"tools.zip", code=1)
    assert not (root/"tools.zip").exists()
    run("kit", "-o", root/"tools.zip")
    with zipfile.ZipFile(root/"tools.zip") as z:
        assert z.testzip() is None
        z.extractall(root)
    py = root/"Tenon-Check/qualify.py"
    subprocess.run([sys.executable, "-B", py, "report", native, "-o", root/"mobile.html"], check=True)
