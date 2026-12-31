"""Exercise static editor packaging with and without the optional module bundler."""
from base64 import b64decode
from gzip import decompress
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import bundles
import sample_pages
import workbench


def fixture(root):
    folder = root / "editor"
    folder.mkdir(parents=True)
    inputs = {"main.bid": b"main(){}", "assets/Wing.bin": b"payload" * 3200, "assets/body.gltf": b"{}"}
    items = [{"path": "assets", "kind": "dir"}]
    with ZipFile(folder / "Meridian.zip", "w") as archive:
        for name, data in inputs.items():
            archive.writestr(name, data)
            items.append(dict(path=name, size=len(data), stamp=sha256(data).hexdigest(),
                              kind="data" if name.endswith(".bin") else "text", editable=name.endswith(".bid")))
    (folder / "tree.json").write_text(json.dumps(dict(items=items)))
    return folder, inputs


def compare(folder, original):
    tree = json.loads((folder / "tree.json").read_bytes())
    records = [item for item in tree["items"] if item["kind"] != "dir"]
    assert len(tree["startup"]) == 2 and len(records) == len(original)
    for row in records:
        name = row["path"]
        if name in tree["startup"]:
            data = b64decode(tree["startup"][name], validate=True)
        else:
            assert row["page"] == "resources/" + row["stamp"] + ".bin"
            data = (folder / row["page"]).read_bytes()
        assert original[name] == data


def check(root, exe):
    folder, original = fixture(root)
    html = '<link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css">' + workbench.ENTRY
    (folder / "index.html").write_text(html)
    workbench.compact(None, folder)
    assert (folder / "index.html").read_text() == html
    if not exe:
        sample_pages.stage(folder)
        compare(folder, original)
        return
    (folder / "a.css").write_text(".first{color:blue}")
    (folder / "b.css").write_text(".second{color:green}")
    (folder / "core.js").write_text("export let value=0;export const add=()=>++value")
    (folder / "app.js").write_text('import {add} from "./core.js";add()')
    (folder / "data.js").write_text('export const value=3')
    worker = 'import {value} from "./data.js";self.x=value'
    for name in ("archive-worker.js", "processor-worklet.js"):
        (folder / name).write_text(worker)
    workbench.compact(exe, folder)
    compare(folder, original)
    page = (folder / "index.html").read_text()
    files = re.findall(r"shell-[0-9a-f]{64}\.(?:js|css)", page)
    assert len(files) == 2 and "app.js" not in page
    for name in files:
        data = (folder / name).read_bytes()
        assert sha256(data).hexdigest() in name
        if name.endswith(".css"):
            assert data.index(b".first") < data.index(b".second")
    if node := shutil.which("node"):
        (folder / "package.json").write_text('{"type":"module"}')
        source = ('import * as c from "./core.js";import "./app.js";'
                  'if(c.value!==1||c.add()!==2||c.value!==2)throw Error("Stale state");'
                  'globalThis.self={};await import("./archive-worker.js");if(self.x!==3)throw Error("Worker");')
        subprocess.run([node, "--input-type=module", "-e", source], cwd=folder, timeout=12, check=True)
    data = b'["' + (b"x" * 8192) + b'"]'
    (folder / "sdk.json").write_bytes(data)
    bundles.encode(root)
    assert decompress((folder / "sdk.json.gz").read_bytes()) == data


with TemporaryDirectory(prefix="tenon-shell-") as temp:
    base = Path(temp)
    folder, _ = fixture(base / "damaged")
    manifest = folder / "tree.json"
    tree = json.loads(manifest.read_bytes())
    tree["items"][1]["stamp"] = "0" * 64
    manifest.write_text(json.dumps(tree))
    try:
        sample_pages.stage(folder)
    except ValueError as exc:
        assert "differs from the project tree" in str(exc)
    else:
        raise AssertionError("Accepted a stale project")
    check(base / "static", None)
    if tool := os.getenv("TENON_ESBUILD"):
        check(base / "packed", tool)
