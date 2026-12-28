"""Copy a closed set of game assets, including pinned composite prefab definitions."""
from collections import defaultdict
import os
from pathlib import Path
import tempfile

from . import asset_recipes
from . import asset_zip as archive
from .dependencies import read
from .document import local
from .graph import Graph
from .move_files import working, snapshot
from .store import digest


def collect(app, root, entries):
    if not isinstance(entries, list) or not 1 <= len(entries) <= 256:
        raise ValueError("请选择 1–256 个入口文件。")
    roots = sorted({archive.asset(name, root=True) for name in entries})
    graph = Graph(app, root, root / "assets")
    graph.scan()
    links, problems = defaultdict(list), {}
    edge = issue = 0

    def update():
        nonlocal edge, issue
        for e in graph.edges[edge:]:
            # Carry cooked outputs. Raw authoring inputs and tool configuration
            # stay private to the source project.
            if e["field"] != "import" and e["to"] != e["from"]:
                links[e["from"]].append(e)
        for err in graph.issues[issue:]:
            if err["level"] == "error":
                problems[err["file"]] = err["detail"]
        edge, issue = len(graph.edges), len(graph.issues)

    update()
    work, files, sdk = list(roots), set(), set()
    while work:
        name = work.pop()
        if name in files:
            continue
        if len(files) >= archive.COUNT:
            raise ValueError("资源包文件数超过上限")
        archive.asset(name)
        path = local(root, root, name)
        if name.startswith("prefabs/.history/"):
            # Normal graph traversal only indexes published heads. Old snapshots
            # may themselves pin a different generation of a child component.
            graph.node(path)
            graph.index(path, None)
            if graph.heads[path] != path.stem:
                raise ValueError(f"预制体合并基准不匹配 {name}")
            update()
        if name not in graph.nodes or not path.is_file():
            raise ValueError(f"项目中缺少可打包的资源 {name}")
        if name in problems:
            raise ValueError(f"{name} · {problems[name]}")
        files.add(name)
        for link in links[name]:
            dst = link["to"]
            if dst.startswith("sdk/"):
                sdk.add(dst[4:])
                continue
            work.append(dst)
            if link["field"] == "prefab" and link["version"] != graph.heads.get(root / dst):
                work.append("prefabs/.history/" + link["version"] + ".tnpf")
    return roots, files, sorted(sdk)


def streams(root, names):
    source = local(root, root, "tenon.stream")
    if not source.exists():
        return []
    result = set()
    for row in read(source).splitlines():
        row = row.strip()
        name = row.removeprefix("world ").strip()
        if name in names and not row.startswith("#"):
            result.add(("world " if row.startswith("world ") else "") + name)
    return sorted(result)


def validate(app, unpacked, data, verify=True):
    roots, files, sdk = collect(app, unpacked, data["roots"])
    if roots != data["roots"] or sdk != data["sdk"]:
        raise ValueError("资源包中的入口或 SDK 依赖不一致。")
    allowed = {p for p in files if Path(p).suffix.lower() in (".tvg", ".tvt")}
    allowed.update("world " + p for p in files if p.endswith(".tnw"))
    if not set(data["stream"]) <= allowed:
        raise ValueError("资源包中的流送设置无效。")
    if "rules" in data:
        asset_recipes.reproduce(app, unpacked, data, files, verify)
    if files != set(data["files"]):
        raise ValueError("资源包内的文件与入口引用不一致。")


def export(app, root, entries, output, sources=False):
    if type(sources) is not bool:
        raise ValueError("无效的源文件选项")
    if output.suffix.lower() != ".zip" or output.exists() or output.is_symlink():
        raise ValueError("请指定新的 ZIP 文件名。")
    if any(root / d in output.resolve().parents for d in ("assets", "prefabs", "sources")):
        raise ValueError("请选择项目资源目录以外的导出路径。")
    with working(root):
        initial = snapshot(root)
        roots, files, sdk = collect(app, root, entries)
        spec = dict(roots=roots, sdk=sdk, stream=streams(root, files))
        if sources:
            asset_recipes.include(root, files, spec)
        output.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix=".tenon-assets-", dir=output.parent) as stage:
            path = Path(stage) / "pack.zip"
            data = archive.write(root, path, spec, files)
            if snapshot(root) != initial:
                raise ValueError("导出期间项目发生变化，请重试。")
            os.link(path, output)
        return dict(spec, count=len(files), files=sorted(files), size=output.stat().st_size,
                    revision=digest(archive.encode(data)))


def install(app, root, file, preview, revision=None, namespace=""):
    from .asset_install import prepare
    with working(root) as stage:
        source = stage / "bundle"
        data = archive.read(file, source)
        if namespace != "":
            from .asset_namespace import rebase
            validate(app, source, data, verify=False)
            source, data = rebase(app, source, data, namespace)
        validate(app, source, data)
        return prepare(app, root, stage, source, data, preview, revision)
