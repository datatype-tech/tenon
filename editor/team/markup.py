"""Resolve TML fields by the engine's source spans. Preserve comments and nested declarations."""
from pathlib import Path
import re

from library.document import Document
from . import lines


def splice(text, edits):
    cursor, result = 0, []
    for start, end, value in sorted(edits):
        if not cursor <= start <= end <= len(text):
            raise ValueError("场景字段范围无效")
        result.extend((text[cursor:start], value))
        cursor = end
    return "".join(result) + text[cursor:]


def fields(doc):
    return {(node, key): span for node, data in doc.nodes.items() for key, span in data["spans"].items()}


def incompatible(*_):
    raise ValueError("两侧都改变了实体层级或声明")


def additions(docs, maps, edits):
    """If both sides insert different fields in one declaration, first normalize the incoming
    insertions. Only transfer fields when the remaining source matches the original exactly.
    """
    left = maps[1].keys() - maps[0].keys()
    right = maps[2].keys() - maps[0].keys()
    if not left or not right or left & right:
        return {}
    doc = docs[2]
    extra, removed = {}, []
    for node, key in sorted(right):
        if not all(node in d.nodes for d in docs):
            return {}
        a, b = doc.nodes[node]["assignments"][key]
        extra.setdefault(node, []).append(doc.text[a:b])
        pos = a
        while pos and doc.text[pos - 1] in " \t":
            pos -= 1
        if pos and doc.text[pos - 1] == "\n" and doc.text[b:b+1] == "\n":
            pos -= 1
        removed.append((pos, b, ""))
    if splice(doc.text, edits[2] + removed) != splice(docs[0].text, edits[0]):
        return {}
    return extra


def merge(app, name, base, local, incoming, choose):
    def parse(text):
        return Document(app, Path(name), text)

    docs = list(map(parse, (base, local, incoming)))
    maps = list(map(fields, docs))
    edits, values = [[], [], []], []
    common = maps[0].keys() & maps[1].keys() & maps[2].keys()
    for node, key in sorted(common):
        raw = []
        for i, doc in enumerate(docs):
            a, b = maps[i][node, key]
            edits[i].append((a, b, f"\0{len(values)}\0"))
            raw.append(doc.text[a:b])
        a, b, c = raw
        value = c if a == b else b if a == c or b == c else choose(f"{node} · {key}", a, b, c)
        values.append(value)
    skeleton = [splice(doc.text, patches) for doc, patches in zip(docs, edits)]
    extra = additions(docs, maps, edits)
    body = skeleton[1] if extra else lines.merge(*skeleton, incompatible)
    used = set()

    def restore(match):
        index = int(match[1])
        if index in used or index >= len(values):
            raise ValueError("同一字段重复出现")
        used.add(index)
        return values[index]

    result = re.sub(r"\0([0-9]+)\0", restore, body)
    if len(used) != len(values) or "\0" in result:
        raise ValueError("字段位置冲突")
    if extra:
        doc = parse(result)
        patches = []
        for node, group in extra.items():
            pos = doc.get(node)["body"]
            patches.append((pos, pos, " " + " ".join(group)))
        result = splice(result, patches)
    parse(result)
    return result
