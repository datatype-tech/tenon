"""A missing adapter, emulation or timed-out evaluation cannot clear a release gate."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

EXE = Path(sys.argv[1]).resolve()
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "editor/qualification"))
from qualify import read, validate


def run(*args, code=0):
    p = subprocess.run([EXE, "qualify", *args], text=True, capture_output=True,
                       env=dict(os.environ, VK_DRIVER_FILES="/missing-vulkan-icd"))
    assert p.returncode == code, (p.returncode, p.stdout, p.stderr)


with tempfile.TemporaryDirectory(prefix="Tenon check ") as folder:
    root = Path(folder)
    native = root/"local.json"
    run("run", "--build", "candidate", "--require", "cpu", "--require", "rtx", "-o", native, code=77)
    data = read(native)
    flags = {t["id"]:t["status"] for t in data["tests"]}
    assert flags["dlss"] == flags["rtx"] == "blocked" and flags["cpu"] == "pass"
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
