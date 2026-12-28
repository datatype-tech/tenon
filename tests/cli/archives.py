"""Release archives must move cleanly and not depend on host file metadata."""
import json
import os
from pathlib import Path
import sys
import tarfile
import tempfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "editor/publish"))
from archives import compress  # noqa: E402
from products import filename, history, artifacts  # noqa: E402


def archives(root):
    assert filename("...") == filename("CON") == "Game"
    package = root / "package"
    package.mkdir()
    (package / "index.html").write_text("Game")
    output = root / "releases/20260101-131722-12345678"
    output.mkdir(parents=True)
    for target in ("linux", "linux-live", "windows", "web"):
        compress(package, output, "Build", target, lambda: None)
    for target in ("linux", "linux-live"):
        with tarfile.open(output / f"Build-{target}-x86_64.tar.gz") as data:
            assert data.getnames() == ["Build/index.html"]
    with zipfile.ZipFile(output / "Build-web.zip") as data:
        assert data.namelist() == ["index.html"]
    with zipfile.ZipFile(output / "Build-windows-x86_64.zip") as data:
        assert data.namelist() == ["Build/index.html"]
    row = dict(id=output.name, target="all", created="2026-01-01 13:17:22", files=artifacts(output, lambda: None))
    meta = output / "release.json"
    meta.write_text(json.dumps(row))
    assert history(output.parent) == [row]
    (output / "Build-web.zip").write_bytes(b"partial")
    assert history(output.parent) == []
    meta.write_text("{}")
    assert history(output.parent) == []
    # Same-second builds must reopen in publication order, including
    # when the limit cuts through a group of identical timestamps.
    newest = []
    for i in range(22):
        dest = output.parent / ("20260101-131723-%08x" % (40 - i))
        dest.mkdir()
        (dest / "run.tnr").write_text(str(i))
        item = dict(row, target="debug", files=artifacts(dest, lambda: None), id=dest.name, created_us=400 + i)
        (dest / "release.json").write_text(json.dumps(item))
        newest.insert(0, item)
    assert history(output.parent) == newest[:20]


def reproducible(root):
    payload = root / "One"
    payload.mkdir()
    source = payload / "game"
    source.write_bytes(b"Linux")
    marker = payload / "许可证.txt"
    marker.write_text("Copyright")
    os.environ["SOURCE_DATE_EPOCH"] = "1700000000"
    first = {}
    for i in range(2):
        dest = root / ("Results" + str(i))
        dest.mkdir()
        source.chmod([0o700, 0o755][i])
        marker.chmod([0o600, 0o664][i])
        for item in (source, marker):
            os.utime(item, (100, i*1000000000))
        for target in ("linux", "linux-arm64", "web", "windows"):
            compress(payload, dest, "发行", target, lambda: None)
        for result in dest.iterdir():
            if i:
                assert first[result.name] == result.read_bytes()
            else:
                first[result.name] = result.read_bytes()
        with tarfile.open(dest / "发行-linux-arm64.tar.gz") as arm:
            assert arm.getmember("发行/game").mode == 0o755
        with tarfile.open(dest / "发行-linux-x86_64.tar.gz") as tar:
            binary, notice = tar.getmembers()
            assert [binary.mode, notice.mode] == [0o755, 0o644]
            assert binary.mtime == 1700000000 and not binary.uname and not binary.gname
        with zipfile.ZipFile(dest / "发行-web.zip") as web:
            assert web.read(marker.name) == b"Copyright"
            assert web.getinfo("game").date_time == (2023, 11, 14, 22, 13, 20)


with tempfile.TemporaryDirectory(prefix="tenon-archive-") as scratch:
    archives(Path(scratch))
    reproducible(Path(scratch))
