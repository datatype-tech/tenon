"""Static dependency graph. One node per file, with source sites on the edges."""
from bisect import bisect_right
from collections import defaultdict
import os
import subprocess

from .dependencies import SDK, TOKEN, builtin, gltf, literals, read
from .document import Document, FILES, MATERIALS, local
from .store import checked_item, digest, entity
from . import landscape, map_links, materials, rigs, prefab_refs, reimport, ui_media, worlds

SKIP = {".git", ".tenon", "build", "out", "dist", "release", "node_modules", "__pycache__", ".history"}
ERRORS = (ValueError, OSError, RecursionError, subprocess.SubprocessError)


def files(root):
    if root.is_symlink():
        raise ValueError("资源目录不能为符号链接。")
    for base, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in SKIP and not d.startswith("build-"))
        for n in sorted(names):
            path = root / os.path.relpath(base, root) / n
            if not n.startswith(".") and not path.is_symlink() and path.is_file():
                yield path


class Graph:
    def __init__(self, app, root, assets):
        self.app, self.root, self.assets = app, root, assets
        self.nodes, self.edges, self.issues = {}, [], []
        self.paths = defaultdict(list)
        self.provided = set()
        self.heads, self.layouts = {}, {}
        self.material_docs = {}

    def key(self, path):
        if self.root in path.parents:
            return path.relative_to(self.root).as_posix()
        return "sdk/" + path.relative_to(SDK).as_posix()

    def node(self, path):
        key = self.key(path)
        if key not in self.nodes:
            ok = not path.is_symlink() and path.is_file()
            self.nodes[key] = {"id": key, "kind": path.suffix.lower()[1:] or "file", "missing": not ok,
                               "size": path.stat().st_size if ok else 0}
        return key

    def problem(self, file, detail, line=0, level="error"):
        self.issues.append({"file": self.key(file), "line": line, "level": level, "detail": str(detail)[:480]})

    def link(self, file, path, field, line=0, name="", **extra):
        src, dest = self.node(file), self.node(path)
        self.edges.append({"from": src, "to": dest, "field": field, "line": line, "entity": name, **extra})
        if self.nodes[dest]["missing"]:
            self.problem(file, f"{name} {field} → {dest} 缺失", line)
        elif (dest.startswith("sdk/") and self.has_list and path not in self.provided and
              file.name != "tenon.assets"):
            self.problem(file, f"{dest} 不在 tenon.assets 中", line)

    def scene(self, file, doc, base, shift=0):
        if file.suffix.lower() == ".tnm":
            self.layouts[self.key(file)] = {n: row["values"].get("type") for n, row in doc.nodes.items()}
        lines = [i for i, char in enumerate(doc.text) if char == "\n"]
        map_links.check(self, file, base, doc.nodes, lines, shift)
        for name, node in doc.nodes.items():
            props = node["values"]
            materials.declaration(self, file, base, name, node, lines, shift)
            for kind, ext in (("terrain", landscape.EXT), ("effect", ".tnfx")):
                if (props.get("type") == kind or kind == "terrain" and props.get("mesh") == kind):
                    if not isinstance(props.get("src"), str) or not props["src"].endswith(ext):
                        self.problem(file, f"{name} 需要引用 {ext} 文件")
            for field, value in node["values"].items():
                if not isinstance(value, str) or not value:
                    continue
                line = bisect_right(lines, node["spans"][field][0]) + 1 - shift
                if field in FILES:
                    try:
                        if field == "src" and value.startswith("builtin:"):
                            path = local(SDK, SDK, builtin(value, node["values"].get("lod", 0)))
                        else:
                            path = local(self.assets, base, value)
                        self.link(file, path, field, line, name)
                    except ERRORS as error:
                        self.problem(file, error, line)
                elif field in MATERIALS or value.startswith("$") and value[1:] in doc.nodes:
                    target = value if field in MATERIALS else value[1:]
                    if target not in doc.nodes and file.suffix == ".tnm":
                        self.problem(file, f"{name}.{field} → {target} 缺失", line)
                    self.link(file, file, field, line, name, target=target)
        for name, tag in doc.links.items():
            path = local(self.root, self.root, "prefabs/"+tag[1]+".tnpf")
            line = bisect_right(lines, tag.start()) + 1 - shift
            self.link(file, path, "prefab", line, name, version=tag[2])

    def index(self, file, draft):
        suffix = file.suffix.lower()
        if suffix == ".tnw":
            worlds.index(self, file)
        elif file.name.endswith(landscape.EXT):
            landscape.index(self, file)
        elif file.name.endswith(rigs.EXT):
            rigs.index(self, file)
        elif file.name.endswith(materials.EXT):
            materials.index(self, file)
        elif suffix == ".json":
            ui_media.index(self, file)
            worlds.layout(self, file)
        elif file.name == "tenon.stream":
            for line, entry in enumerate(read(file).splitlines(), 1):
                entry = entry.strip()
                if entry and not entry.startswith("#"):
                    path = local(self.assets, self.root, entry.removeprefix("world ").strip())
                    self.link(file, path, "stream", line)
        elif suffix == ".tnpf":
            data, raw = checked_item(file)
            self.heads[file] = digest(raw)
            origin = local(self.assets, self.assets, data["origin"])
            self.scene(file, entity(self.app, data["entity"])[0], origin.parent, 1)
        elif suffix == ".tnm":
            text = draft[1].decode() if draft and draft[0] == file else read(file)
            self.scene(file, Document(self.app, file, text), file.parent)
        elif suffix in (".glb", ".gltf"):
            for field, uri in gltf(file):
                try:
                    self.link(file, local(self.assets, file.parent, uri), field)
                except ERRORS as error:
                    self.problem(file, error)
        elif suffix == ".bid":
            for literal, line in literals(file):
                candidates = self.paths[literal]
                # A project-root path is exact. A basename is a fallback for
                # scripts that combine a directory and filename at runtime.
                exact = self.assets / literal
                if exact in candidates:
                    self.link(file, exact, "literal", line)
                elif len(candidates) == 1:
                    self.link(file, candidates[0], "literal", line)
                elif not candidates and literal.endswith(".tnm"):
                    self.problem(file, f"未解析到关卡字面量 {literal}", line, "warning")
        elif file.name == "tenon.assets":
            for line, value in enumerate(read(file).splitlines(), 1):
                value = value.strip()
                if value and not value.startswith("#"):
                    path = local(SDK, SDK, value)
                    self.provided.add(path)
                    self.paths[path.name].append(path)
                    self.link(file, path, "sdk", line)
        elif file.name.startswith("tenon.web."):
            text = read(file)
            for token in TOKEN.finditer(text):
                path = local(self.assets, self.assets, token[1])
                self.link(file, path, "TENON_ASSET", text.count("\n", 0, token.start())+1)

    def scan(self, draft=None):
        standalone = self.root == self.assets
        library = local(self.root, self.root, "prefabs")
        # A single file can live in a home or temporary directory. Limit that
        # view to the selected level, its linked templates and referenced models.
        paths = [draft[0]] if standalone and draft else list(files(self.assets))
        for file in paths:
            self.paths[file.relative_to(self.assets).as_posix()].append(file)
            if file.parent != self.assets:
                self.paths[file.name].append(file)
        sources = [] if standalone else [p for p in files(self.root) if self.assets not in p.parents and
                  library not in p.parents and (p.suffix == ".bid" or p.name.startswith("tenon.web."))]
        self.has_list = not standalone and (self.root / "tenon.assets").is_file()
        if not standalone and (self.root / "tenon.stream").is_file():
            sources.insert(0, local(self.root, self.root, "tenon.stream"))
        # Scene and prefab checks depend on the complete shared SDK list.
        manifests = [local(self.root, self.root, "tenon.assets")] if self.has_list else []
        heads = [p for p in files(library) if p.suffix == ".tnpf" and p.parent == library]
        if standalone and draft:
            heads = sorted(prefab_refs.related(heads, draft[1]))
        for file in manifests + heads + paths + sources:
            self.node(file)
            try:
                self.index(file, draft)
            except ERRORS as error:
                self.problem(file, error)
        if standalone and draft:
            for key, item in list(self.nodes.items()):
                if item["kind"] in ("gltf", "glb") and not item["missing"] and not key.startswith("sdk/"):
                    try:
                        path = local(self.root, self.root, key)
                        self.index(path, None)
                    except ERRORS as error:
                        self.problem(self.root / key, error)
        worlds.audit(self)
        prefab_refs.audit(self)
        reimport.audit(self)
        referenced = {e["to"] for e in self.edges if e["to"] != e["from"] and e["field"] != "recipe"}
        for file in paths:
            key = self.key(file)
            if file.suffix not in (".tnm", ".txt", ".md") and key not in referenced:
                self.nodes[key]["unreferenced"] = True
        return {"schema": 1, "project": self.root.name, "draft": self.key(draft[0]) if draft else "",
                "nodes": sorted(self.nodes.values(), key=lambda n: n["id"]), "edges": self.edges,
                "issues": self.issues}
