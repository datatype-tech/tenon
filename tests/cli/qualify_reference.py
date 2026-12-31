"""Test paired captures in a private temporary directory. Only the reference uses a real renderer."""
from hashlib import sha256
import json
import subprocess
from zipfile import ZipFile

from common import EXE
from frame_contract import describe
import frame_reference
import review_input


def call(status, *args):
    result = subprocess.run([EXE, "qualify", *args], text=True, capture_output=True, timeout=260)
    assert result.returncode == status, (result.stdout, result.stderr)
    return result


def execute(folder, row):
    """The synthetic source is a parser fixture, never a standalone hardware report."""
    key = row["id"]
    record = {"schema":"tenon.hardware/1", "system":"simulated test only", "time":"2026-01-01T00:00:00Z",
              "build":"parser fixture", "tests":[
                  {"id":"rtx", "status":"pass", "metrics":{},
                   "detail":"Vulkan RT | NVIDIA (vendor 4318, physical GPU 3 frames 96x56 Tenon verify PASS · TEST"},
                  row]}
    command = ["reference", folder, "--channel", key, "-o", folder/"reference.zip"]
    document = folder/"record.json"
    for hashes in (None, {"engine":"f"*64}):
        document.write_text(json.dumps(dict(record, sha256=hashes)))
        assert "original qualification" in call(1, *command).stderr
        assert not command[-1].exists()
    document.write_text(json.dumps(dict(record, sha256={"engine":sha256(EXE.read_bytes()).hexdigest()})))
    call(2, *command, "--device", "0")
    call(2, *command, "--channel", "live-"+key)
    call(2, *command, "--spp", "0")
    call(0, *command)
    call(2, *command)
    current = folder/"capture.zip"
    call(0, "frames", folder, "--channel", key, "-o", current)
    with ZipFile(command[-1]) as bundle:
        assert bundle.testzip() is None
        manifest = json.loads(bundle.read("review.json"))
        assert manifest["samplingHz"] == 90 and manifest["grid"]["source"] == sha256(current.read_bytes()).hexdigest()
        assert manifest["backend"] == "cpu" and [r["index"] for r in manifest["items"]] == list(range(7))
        assert len({bundle.read(row["file"])[:65536] for row in manifest["items"]}) == 7
    scores = ["score", current, "--reference", command[-1], "--check", "generated", "-o", folder/"scores.json"]
    call(1, *scores, "--scale", "2")
    call(0, *scores)
    result = json.loads(scores[-1].read_bytes())
    assert result["scale"] == 3 and not result["skipped"]
    assert result["check"]["pairs"] == 4 and result["summary"]["pairs"] == 7
    print("Reference | simulated parser input, real Full HD CPU render, verified archive and seven phases")


def contract(name, details, rejects):
    review = describe(name, details)
    grid = frame_reference.plan(name, review, "d"*64, "cpu", 1)
    indices = [entry["index"] for entry in grid["items"]]
    assert indices[0] == 0 and indices[-1] == grid["rendered"]-1
    if name == "dlss-fg6":
        assert indices == [0,7,8,9,10,11,12]
    if name == "dlss-dynamic-fg":
        assert indices == [0,11,12,23,24,25,26]
    for patch in ({"generated":1}, {"backend":"dlss"}, {"version":1}, {"samplingHz":30},
                  {"grid":dict(grid["grid"], spp=0)}, {"items":grid["items"][1:]},
                  {"items":grid["items"][:-1]}, {"items":list(reversed(grid["items"]))}):
        rejects(review_input.timeline, dict(grid, **patch))
