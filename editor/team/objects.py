"""Merge JSON members and stable-ID arrays without aligning unrelated objects by index."""
import json
import re

ABSENT = object()


def parse(text):
    def mapping(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError("JSON 含有重复字段")
        return obj

    data = json.loads(text, object_pairs_hook=mapping)
    compact(data)
    return data


def compact(value):
    if value is ABSENT:
        return None
    return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True,
                      separators=(",", ":"))


def keyed(value):
    result = {}
    for row in value:
        if not isinstance(row, dict) or not isinstance(row.get("id"), str) or row["id"] in result:
            return None
        result[row["id"]] = row
    return result


def merge(base, local, incoming, choose):
    def visit(path, a, b, c, depth):
        if depth > 64:
            raise ValueError("JSON 嵌套层数过多")
        old, ours, theirs = map(compact, (a, b, c))
        if old == ours:
            return c
        if ours == theirs or old == theirs:
            return b
        if all(isinstance(t, dict) for t in (a, b, c)):
            result = {}
            for name in dict.fromkeys([*b, *c, *a]):
                address = path + "/" + name.replace("~", "~0").replace("/", "~1")
                value = visit(address, a.get(name, ABSENT), b.get(name, ABSENT),
                              c.get(name, ABSENT), depth + 1)
                if value is not ABSENT:
                    result[name] = value
            return result
        if all(isinstance(t, list) for t in (a, b, c)):
            groups = list(map(keyed, (a, b, c)))
            if all(group is not None for group in groups):
                original = list(groups[0])
                if all(list(group)[:len(original)] == original for group in groups[1:]):
                    merged = visit(path + "/id", *groups, depth + 1)
                    return list(merged.values())
        picked = choose(path or "/", old, ours, theirs)
        return b if picked == ours else c

    result = visit("", *map(parse, (base, local, incoming)), 0)
    match = re.search(r"\n([ \t]+)\S", local)
    indent = match[1] if match else None
    text = json.dumps(result, indent=indent, ensure_ascii=False, allow_nan=False,
                      separators=None if indent else (",", ":"))
    return text + ("\n" if local.endswith("\n") else "")
