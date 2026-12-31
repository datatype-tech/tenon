"""Compile a template to plain TML, then reapply only local property overrides."""
import json
import os
from pathlib import Path

from .document import Document, FILES, MATERIALS, identifier, local, splice
from .store import entity


def reference(field, value, names):
    if isinstance(value, list):
        return [reference(field, v, names) for v in value]
    if isinstance(value, str):
        if field in MATERIALS and value in names:
            return names[value]
        if value.startswith("$") and value[1:] in names:
            return "$" + names[value[1:]]
    return value


def expand(store, key, version, name, data):
    doc, nodes = entity(store.app, data["entity"])
    root = nodes[0]
    origin = local(store.assets, store.assets, data["origin"]).parent
    names = {n["name"]: name if n is root else name + "__" + n["name"] for n in nodes}
    edits = [(root["body"], root["body"], f"\n    # @tenon-prefab {key} {version}\n    ")]
    # Component versions belong to the authoring template. Keep a single
    # owner in the level so field overrides only have one merge base.
    edits.extend((*tag.span(), "") for tag in doc.links.values())
    for n in nodes:
        offset = n["identifier"]
        edits.append((offset, offset + len(n["name"]), names[n["name"]]))
        for field, value in n["values"].items():
            mapped = reference(field, value, names)
            if field in FILES and isinstance(value, str) and value and not value.startswith("builtin:"):
                resource = local(store.assets, origin, value)
                if origin != store.level.parent:
                    mapped = os.path.relpath(resource, store.level.parent).replace(os.sep, "/")
            if mapped != value:
                token = mapped if field in MATERIALS and isinstance(mapped, str) and mapped in names.values() else (
                    json.dumps(mapped, ensure_ascii=False, allow_nan=False))
                edits.append((*n["spans"][field], token))
    start = root["start"]
    body = splice(data["entity"], [(s-start, e-start, t) for s, e, t in edits])
    return body.replace(f"{version}\n    \n", f"{version}\n", 1)


def snapshot(store, key, version, name, cache):
    if (key, version, name) not in cache:
        data, actual = store.load(key, version)
        text = expand(store, key, actual, identifier(name), data)
        # Validate the expanded declaration with the same parser. Shift offsets
        # relative to the root when applying edits to the standalone subtree.
        doc = Document(store.app, Path("Instance.tnm"), "level Instance {\n" + text + "\n}")
        if list(doc.links) != [name] or doc.content(name) != text:
            raise ValueError("无效的实例树。")
        cache[(key, version, name)] = doc
    return cache[(key, version, name)]


def overrides(base, current, name):
    old, local_nodes = base.subtree(name), current.subtree(name)
    if old.keys() != local_nodes.keys():
        raise ValueError("实例的层级已改变。请解除关联以保留结构，或还原整个实例。")
    changes = {}
    for key, node in old.items():
        new = local_nodes[key]
        if (key != name and node["parent"] != new["parent"]) or node["values"].keys() - new["values"].keys():
            raise ValueError("实例的父级或字段结构已改变。")
        for field, value in new["values"].items():
            if field not in node["values"] or node["values"][field] != value:
                first, end = new["spans"][field]
                changes[key, field] = current.text[first:end].replace("\r\n", "\n")
    return changes


def merge(base, latest, name, changes):
    start = latest.get(name)["start"]
    edits, additions = [], {}
    for (node, key), raw in changes.items():
        if node not in latest.nodes or (key not in latest.get(node)["values"] and key in base.get(node)["values"]):
            raise ValueError(f"新版已删除 {node}.{key}，请还原实例或解除关联。")
        item = latest.get(node)
        if key in item["spans"]:
            a, b = item["spans"][key]
            edits.append((a-start, b-start, raw))
        else:
            at = item["body"]-start
            additions[at] = additions.get(at, "") + f" {key}={raw};"
    edits.extend((at, at, text) for at, text in additions.items())
    return splice(latest.content(name), edits)
