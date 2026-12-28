"""Rebase TML paths and produce new content hashes for pinned prefab versions."""
import json
from pathlib import Path

from .dependencies import read
from .document import Document, FILES, local, splice
from .store import LIMIT, Store, checked_item, digest, entity


class Templates:
    def __init__(self, view, app):
        self.view = view
        self.store = Store(app, view.root / "assets" / "Move.tnm")
        self.memo = {}

    def rewrite(self, doc, level, stack=()):
        edits = []
        after = self.view.after(level)
        if not stack and after.stem != level.stem:
            start = doc.nodes["Game"]["identifier"]
            if doc.text[start:start+len(level.stem)] != level.stem:
                raise ValueError(f"无法定位关卡名称 {level}")
            edits.append((start, start+len(level.stem), after.stem))
        for node in doc.nodes.values():
            for key in FILES.intersection(node["values"]):
                value = node["values"][key]
                if not isinstance(value, str) or not value or key == "src" and value.startswith("builtin:"):
                    continue
                path = self.view.relative(level, value)
                if path != value:
                    edits.append((*node["spans"][key], json.dumps(path, ensure_ascii=False)))
        for tag in doc.links.values():
            child = self.pin(tag[1], tag[2], stack)
            name = self.view.after(Path("prefabs") / (tag[1] + ".tnpf")).stem
            if name != tag[1]:
                edits.append((*tag.span(1), name))
            if child != tag[2]:
                edits.append((*tag.span(2), child))
        return splice(doc.text, edits)

    def archive(self, raw):
        name = Path("prefabs/.history") / (digest(raw) + ".tnpf")
        path = self.view.work / name
        if path.exists():
            if checked_item(path)[1] != raw:
                raise ValueError("预制体历史版本校验失败。")
        else:
            self.view.write(name, raw)

    def pin(self, key, version="", stack=()):
        link = key, version
        if link in self.memo:
            return self.memo[link]
        if link in stack or len(stack) >= 16:
            raise ValueError(f"预制体依赖循环或层级过深 {key}")
        head = self.store.path(key)
        data, raw = checked_item(head)
        current = not version or version == digest(raw)
        if not current:
            data, raw = checked_item(self.store.path(key, version))
            if version != digest(raw):
                raise ValueError(f"预制体历史版本校验失败 {key}")
        level = local(self.store.assets, self.store.assets, data["origin"]).relative_to(self.view.root)
        doc, _ = entity(self.store.app, data["entity"])
        wrapped = self.rewrite(doc, level, (*stack, link))
        body = wrapped.removeprefix("level Prefab {\n").removesuffix("\n}")
        origin = self.view.after(level).relative_to("assets").as_posix()
        if body != data["entity"] or origin != data["origin"]:
            data.update(entity=body, origin=origin)
            encoded = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()
            if len(encoded) > LIMIT:
                raise ValueError(f"重写后的预制体超过 2 MiB {key}")
            entity(self.store.app, body)
            if current:
                source = head.relative_to(self.view.root)
                target = self.view.after(source)
                if source == target:
                    self.archive(raw)
                self.view.write(target, encoded)
            else:
                # Pinned snapshots are immutable. Save a rebased sibling so
                # override comparisons still use the same historical content.
                self.archive(encoded)
            raw = encoded
        result = digest(raw)
        self.memo[link] = result
        if current:
            self.memo[(key, "")] = result
        return result

    def run(self):
        for name in sorted(self.view.start):
            if name.parent == Path("prefabs") and name.suffix == ".tnpf":
                self.pin(name.stem)
            if name.parts[0] == "assets" and name.suffix.lower() == ".tnm":
                path = self.view.root / name
                doc = Document(self.store.app, path, read(path))
                text = self.rewrite(doc, name)
                if text != doc.text:
                    self.view.write(self.view.after(name), text.encode())
