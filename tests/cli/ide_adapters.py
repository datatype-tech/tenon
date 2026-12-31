"""Review configured adapter files in the editor and inspect the real release tarballs."""
from hashlib import sha256
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory

from common import EXE, ROOT
from ide_host import live


def stub(folder, cc, name):
    path = folder / name
    cmd = [cc, "-shared", "-O1", "-x", "c", "-", "-o", path]
    code = "void *tenon_ngx_live(unsigned a, unsigned long long b) { return 0; }"
    if "mingw" in cc:
        code = "__declspec(dllexport) " + code
    else:
        cmd.insert(1, "-fPIC")
    subprocess.run(cmd, input=code.encode(), check=True)
    return path


def contents(folder, lib, notice):
    records = sorted(folder.glob("*/*.tar.gz"))
    assert len(records) == 2, records
    attached = []
    for package in records:
        with tarfile.open(package) as archive:
            match = [p for p in archive.getnames() if p.endswith("/bin/libtenon_ngx.so")]
            text = [p for p in archive.getnames() if p.endswith("/licenses/NGX.txt")]
            assert len(match) == len(text) <= 1
            if match:
                assert archive.extractfile(match[0]).read() == lib.read_bytes()
                assert archive.extractfile(text[0]).read() == notice.read_bytes()
            attached.append(bool(match))
    assert sorted(attached) == [False, True], attached


def review(work):
    project = work / "Workshop"
    subprocess.run([EXE, "init", project, "--template", "starter"], check=True)
    if "TENON_TEST_LOCAL_MODULE" in os.environ:
        module = Path(os.environ["TENON_TEST_LOCAL_MODULE"])
    else:
        module = stub(work, "cc", "fixture.so")
    notice = work / "local.txt"
    notice.write_bytes(b"Test fixture\r\n")
    os.environ.update(TENON_PACKAGE_NGX_LINUX=str(module), TENON_LIVE_NGX_LINUX=str(module),
                      TENON_LIVE_NGX_NOTICE=str(notice), TENON_LIVE_NGX_WINDOWS="", CHROME=sys.argv[3])
    if cc := shutil.which("x86_64-w64-mingw32-gcc"):
        os.environ["TENON_LIVE_NGX_WINDOWS"] = str(stub(work, cc, "fixture.dll"))
    with live("editor", project) as request:
        entries = request("/editor/api/adapters")
        assert entries["linux"]["state"] == "ready", entries
        assert entries["windows"]["state"] == ("ready" if cc else "missing")
        assert entries["desktop"]["sha256"] == sha256(module.read_bytes()).hexdigest()
        assert str(work) not in str(entries)
        pair = {key: entries[key]["sha256"] for key in ("desktop", "notice")}
        for target, value in (("web", {}), ("linux", None), ("windows", pair), ("linux", {"path": str(module)}),
                              ("linux", {"desktop": pair["desktop"]}), ("linux", {**pair, "desktop": "1" * 64})):
            request("/run", {"target": target, "adapters": value}, status=400)
        raw = notice.read_bytes()
        notice.write_bytes(b"New document")
        request("/run", {"target": "linux", "adapters": pair}, status=400)
        notice.write_bytes(bytes([255, 254]))
        assert request("/editor/api/adapters")["notice"]["state"] == "invalid"
        notice.write_bytes(raw)
        script = ROOT / "tests/portable/ide_adapters.mjs"
        subprocess.run([sys.argv[2], script, request.url], check=True, timeout=420)
    contents(project / "build/releases", module, notice)
    candidate = work / "no-entry.so"
    subprocess.run(["cc", "-shared", "-fPIC", "-x", "c", "-", "-o", candidate],
                   input=b'const char *diagnostic = "tenon_ngx_live";', check=True)
    assert b"tenon_ngx_live" in candidate.read_bytes()
    os.environ["TENON_PACKAGE_NGX_LINUX"] = str(candidate)
    with live("editor", project) as request:
        entries = request("/editor/api/adapters")
        assert entries["desktop"]["state"] == "invalid"
        assert entries["linux"]["state"] == "ready"
        assert len(request("/state")["releases"]) == 2


with TemporaryDirectory(prefix="tenon-adapters-") as temp:
    review(Path(temp))
