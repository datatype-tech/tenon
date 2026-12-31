"""Round-trip real and browser frame records through the relocatable viewer."""
from base64 import b64encode
from hashlib import sha256
import json
import re
import subprocess

from common import check, EXE, run


def viewer(*args, expect=0):
    p = subprocess.run([EXE, "frames", *args], capture_output=True, text=True, timeout=15)
    assert p.returncode == expect, (p.returncode, p.stdout, p.stderr)
    return p.stdout + p.stderr


def frames(root):
    assert "REPORT.html" in viewer("--help")
    viewer("-o", root / "blank.html")
    native = root / "desktop.json"
    run("--width", 96, "--height", 54, "--spp", 1, "--frames", 2, "--trace", native, "-o", root / "out.png")
    web = root / "浏览器 & demo.json"
    title = "</script><img alt='example'>"
    web.write_text(json.dumps({"version": 1, "game": title, "samples": [{"frame": 1, "ms": 2, "cpu": 1}]}))
    output = root / "帧 记录" / "report.html"
    viewer(web, native, "-o", output, "--metric", "gpuTrace")
    for key in ("rays", "filmPixels", "textureSent", "gpuBuild", "gpuRR", "gpuBatches", "gpuFilmRead", "gpuInputUpload",
                "rtInstances", "rtBuilt", "rtReused", "rtBuiltFaces", "rtReusedFaces", "rtEvicted",
                "rtInactive", "rtTop", "rtGrouped", "rtRefit", "gpuTone", "gpuOutputRead", "gpuHud", "gpuHudUpload",
                "sentReal", "sentGenerated", "sentMiss", "sentRedraw", "queueGap", "screenGap", "queueBlock",
                "seenImages", "frameTarget", "generationMs", "frameMultiplier", "dlssTarget", "dlssFrame",
                "pipelineCount", "pipelineValid", "pipelineBytes", "pipelineHits", "pipelineTime",
                "tileSampled", "tilePrioritized", "tileFeedback",
                "gpuComputeThreads", "gpuFilterThreads", "nvInput", "gpuBlits", "treeDepth", "regionSaved", "regionTime",
                "streamSources", "streamRequests", "streamResident", "streamErrors"):
        viewer(web, native, "-o", root / f"{key}.html", "--metric", key)
    page = output.read_text()
    assert title not in page and '<script src=' not in page and 'src="viewer.js"' not in page
    content = re.search('<script type="application/json" id="capture">(.*?)</script>', page).group(1)
    capture = json.loads(content)
    assert capture["metric"] == "gpuTrace"
    assert capture["files"] == [{"name": f.name, "data": json.loads(f.read_text())} for f in (web, native)]
    for tag in ("style", "script"):
        code = re.search(f"<{tag}>(.*?)</{tag}>", page, re.S).group(1)
        assert "'sha256-" + b64encode(sha256(code.encode()).digest()).decode() + "'" in page
    viewer(native, "-o", output, expect=2)
    assert output.read_text() == page
    unused = root / "unused.html"
    viewer(web, web, web, "-o", unused, expect=2)
    viewer(web, "--metric", "unexpected", "-o", unused, expect=2)
    for broken in ("", "[]", "{}", '{"version":1,"samples":[]}', '{"traceEvents":[{"cat":"other"}]}'):
        web.write_text(broken)
        viewer(web, "-o", unused, expect=2)
        assert not unused.exists()


check({"frames": frames})
