"""Editor-only prefab operations. The runtime sees ordinary, fully expanded TML."""
import subprocess

from . import assembly
from .document import Document, identifier, indent, splice
from .expand import merge, overrides, snapshot
from .store import Store

OPS = ("instantiate", "unpack", "sync", "revert", "detach", "sync_all")


class Library(Store):
    publish = assembly.publish

    def document(self, raw):
        return Document(self.app, self.level, raw.decode())

    def catalog(self, raw):
        doc = self.document(raw)
        items, linked, problems, seen = [], [], [], {}
        if self.folder().is_dir():
            for path in sorted(self.folder().glob("*.tnpf")):
                try:
                    data, version = self.load(path.stem)
                    items.append({"name": path.stem, "version": version, "origin": data["origin"],
                                  "pins": assembly.parts(data)})
                except (ValueError, OSError) as error:
                    problems.append(f"{path.name} · {error}")
        assembly.dependencies(items)
        for name, tag in doc.links.items():
            key, version = tag.groups()
            row = {"entity": name, "prefab": key, "version": version}
            try:
                _, head = self.load(key)
                row["latest"] = head
                row["nested"] = self.load(key, version)[0]["schema"] == 2
                base = snapshot(self, key, version, name, seen)
                changes = overrides(base, doc, name)
                row["overrides"] = [f"{k}.{f}" for k, f in changes]
                if head != version:
                    merge(base, snapshot(self, key, head, name, seen), name, changes)
            except (OSError, ValueError, subprocess.TimeoutExpired) as error:
                row["error"] = str(error)
            linked.append(row)
        return {"items": items, "links": linked, "problems": problems,
                "owners": {name: doc.owner(name) for name in doc.nodes}}

    def patch(self, raw, change):
        doc = self.document(raw)
        op, name = change["op"], change.get("entity")
        if op == "sync_all":
            return self.sync(doc, change.get("versions")).encode()
        node = doc.get(name)
        if op == "instantiate":
            if doc.owner(name):
                raise ValueError("不能在已关联的实例中创建新的实例。")
            root = identifier(change.get("name"))
            key = identifier(change.get("prefab"))
            _, head = self.load(key)
            if change.get("version") != head:
                raise ValueError("模板版本已更新，请刷新预制体库。")
            template = snapshot(self, key, head, root, {})
            if doc.nodes.keys() & template.subtree(root).keys():
                raise ValueError("实例或子实体与当前关卡重名，请更换实例名。")
            at = node["end"]-1
            pad = indent(doc.text, at)
            if doc.text[doc.text.rfind("\n", 0, at)+1:at].strip():
                pad = indent(doc.text, node["start"])
                before = doc.eol + pad
            else:
                before = ""
            block = template.content(root).replace("\n", doc.eol+pad+"    ")
            insertion = before + "    " + block + doc.eol + pad
            return splice(doc.text, [(at, at, insertion)]).encode()
        if name not in doc.links:
            raise ValueError("请选择预制体实例根节点。")
        if op == "unpack":
            return assembly.unpack(self, doc, name)
        if op == "detach":
            return splice(doc.text, [(*doc.links[name].span(), "")]).encode()
        return splice(doc.text, [self.replace(doc, name, change.get("version"), op == "revert")]).encode()

    def sync(self, doc, versions):
        replacements = []
        if not isinstance(versions, dict):
            raise ValueError("请先刷新预制体库。")
        for root, tag in doc.links.items():
            version = versions.get(tag[1])
            if not version or version != self.load(tag[1])[1]:
                raise ValueError(f"子预制体 {tag[1]} 版本已改变，请重新打开预制体库。")
            if version != tag[2]:
                replacements.append(self.replace(doc, root, version, False))
        return splice(doc.text, replacements)

    def replace(self, doc, name, expected, reset):
        key, old = doc.links[name].groups()
        _, head = self.load(key)
        if expected != head:
            raise ValueError("预制体已经更新，请刷新后重试。")
        node = doc.get(name)
        if not reset and old == head:
            return node["start"], node["end"], doc.content(name)
        cache = {}
        target = snapshot(self, key, head, name, cache)
        if reset:
            body = target.content(name)
        else:
            base = snapshot(self, key, old, name, cache)
            body = merge(base, target, name, overrides(base, doc, name))
        result = body.replace("\n", doc.eol + indent(doc.text, node["start"]))
        return node["start"], node["end"], result
