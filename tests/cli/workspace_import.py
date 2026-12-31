"""Verify the workspace importer using the real local SDK and a compressed project."""
from zipfile import ZIP_DEFLATED, ZipFile
import json
import subprocess

from common import EXE, ROOT
from ide_host import client, live


def pack(rows):
    """Use the same manifest framing as the workspace's browser client."""
    manifest = []
    for name, data in rows:
        if data is None:
            manifest.append(dict(path=name, size=0, directory=True))
        else:
            manifest.append(dict(path=name, size=len(data)))
    raw = json.dumps(manifest).encode()
    return len(raw).to_bytes(4, "little") + raw + b"".join(data or b"" for _, data in rows)


def rejected(hub, folder):
    """Rejected or interrupted imports leave neither a project nor a partial directory behind."""
    mime = {"Content-Type": "application/octet-stream"}
    path = "/import?name=Test"
    start = [("main.bid", b"module"), ("bid.mod", b"package sample 1.0.0")]
    hub(path, pack(start), 415)
    hub(path, pack(start), 403, {**mime, "Origin": "null"})
    hub("/import?name=Test/Other", pack(start), 400, mime)
    hub("/import?name=.cache", pack(start), 400, mime)
    hub("/import?name=Test&name=Other", pack(start), 400, mime)
    hub(path, pack(start)[:-1], 400, mime)
    hub(path, pack(start[:1]), 400, mime)
    for rows in [
            [("assets/Demo.png", b"a"), ("assets/demo.png", b"b")],
            [("assets/Note.txt", b"a"), ("assets/note.txt/data.png", b"b")],
            [("assets/empty", None), ("assets/empty", None)],
            [("assets/empty", None), ("assets/extra.txt", b"bad\0data")],
            [("assets/test.bin", b""), ("assets/broken.bid", b"\xff")],
            [("assets/Notes", None), ("assets/./file.txt", b"a")],
            [("build/runner", b"old")], [("assets/executable.exe", b"old")],
            [("assets", None), ("assets/con.txt", b"text")]]:
        hub(path, pack(start + rows), 400, mime)
        assert not list(folder.iterdir())
    protected = folder / "Test"
    protected.mkdir()
    hub(path, pack(start), 400, mime)
    hub("/import?name=test", pack(start), 400, mime)
    assert protected.is_dir() and not list(protected.iterdir())
    protected.rmdir()


def check(root, node):
    """Move a template through the archive reader, local project list and compiler."""
    folder = root / "Imported Projects"
    folder.mkdir()
    source = root / "Gallery"
    subprocess.run([EXE, "init", source, "--template", "scene"], check=True, timeout=60)
    archive = root / "Gallery.zip"
    expected = {"assets/说明.txt": b"\xef\xbb\xbfreview\r\n"}
    for path in source.rglob("*"):
        name = path.relative_to(source)
        if path.is_file() and all(not p.startswith(".") and p not in ("build", "bid_packages") for p in name.parts):
            expected[name.as_posix()] = path.read_bytes()
    with ZipFile(archive, "x", compression=ZIP_DEFLATED) as bundle:
        for name, data in expected.items():
            bundle.writestr("Gallery/" + name, data)
        bundle.writestr("Gallery/assets/empty/", b"")
    wrong = root / "Not a project.zip"
    wrong.write_bytes(b"Incomplete")
    with live("editor", "--projects", folder) as hub:
        for page in ("archive-worker.js", "archive.js", "vendor.js", "project-language.js", "zip-layout.js"):
            assert hub("/" + page, raw=True) == (ROOT / "editor/ide/web" / page).read_bytes(), page
        rejected(hub, folder)
        subprocess.run([node, ROOT / "tests/portable/workspace_import.mjs", hub.url, archive, wrong],
                       check=True, timeout=120)
        names = {row["name"] for row in hub("/projects")["items"]}
        assert names == {"Gallery", "琥珀庭 02"}, names
        for name in names:
            target = folder / name
            assert (target / "assets/empty").is_dir()
            for filename, content in expected.items():
                assert (target / filename).read_bytes() == content, filename
            active = client(hub("/open", {"name": name})["url"])
            assert active("/editor/api/tree")["hub"].startswith(hub.url)
            subprocess.run([EXE, "check", target], check=True, timeout=60)
        assert not list(folder.glob(".tenon-import-*"))
        print("ZIP archive to SDK, bilingual UI, code check and original bytes OK")
