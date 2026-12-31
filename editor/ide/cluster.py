"""Inspect static glTF parts and save TVG files through the command-line encoder."""
from hashlib import sha256
import json
from pathlib import Path
import tempfile

from library.dependencies import gltf
from library.document import local
from library.recipes import checksum, file, parse
from jobs import Busy
from workspace import engine
from . import files, writes


def revision(root, source):
    """Include external buffers and textures in the inspection that selected a part."""
    paths = {source}
    for _, uri in gltf(source):
        target = local(root / "assets", source.parent, uri)
        paths.add(file(root, target.relative_to(root).as_posix()))
    digest = sha256()
    for path in sorted(paths):
        if not path.is_file():
            raise ValueError(f"模型依赖缺失 · {path.name}")
        digest.update(path.relative_to(root).as_posix().encode("utf-8") + b"\0")
        digest.update(checksum(path).encode("ascii"))
    return digest.hexdigest()


def request(project, data):
    root = project.root
    name = data.get("path")
    source = files.locate(root, name)
    if not name.startswith("assets/") or source.suffix not in (".gltf", ".glb"):
        raise ValueError("请选择 assets 目录下的 glTF 或 GLB 文件")
    file(root, name)
    original = revision(root, source)

    def check():
        if revision(root, source) != original:
            raise Busy("模型或依赖已更改，请重新选择部件")

    if "part" not in data:
        parts = json.loads(engine(project.app, "cluster", source, "--inspect"))
        check()
        return {**parts, "revision":original}
    if original != data.get("revision"):
        raise Busy("模型或依赖已更改，请重新选择部件")
    output = data.get("output")
    spec = parse(root, {"tool":"cluster", "source":name, "output":output, "part":data["part"]})
    writes.destination(root, output)
    with tempfile.TemporaryDirectory(prefix="tenon-pages-") as folder:
        path = Path(folder) / "draft.tvg"
        engine(project.app, "cluster", source, *spec["args"], "-o", path)
        check()
        with path.open("rb") as stream:
            return writes.create(root, output, stream=stream, size=path.stat().st_size, binary=True)
