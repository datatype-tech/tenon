"""Compose versioned children into a parent with one merge boundary per level."""
from .document import Document, MARK, identifier, indent, local, splice
from .expand import overrides, snapshot
from .store import entity, exclusive


def parts(data):
    return [tag.groups() for tag in MARK.finditer(data["entity"])]


def depth(root, children, known=None):
    heights = {} if known is None else known

    def visit(key, stack):
        if key in stack:
            raise ValueError("预制体循环引用 " + " → ".join((*stack, key)))
        if len(stack) >= 16:
            raise ValueError("组合预制体最多 16 层。")
        if key not in heights:
            height = 1 + max((visit(child, (*stack, key)) for child in children(key)), default=0)
            if height > 16:
                raise ValueError("组合预制体最多 16 层。")
            heights[key] = height
        return heights[key]

    return visit(root, ())


def validate(store, key, data, doc, name):
    # Follow current *heads*, even though each body is pinned. Otherwise
    # updating an old child could make refreshing its parents cyclic.
    size = 0

    def children(item):
        nonlocal size
        content = data if item == key else store.load(item)[0]
        size += len(content["entity"].encode())
        if size > 32 * 1024 * 1024:
            raise ValueError("预制体依赖的展开内容超过 32 MiB。")
        return {child for child, _ in parts(content)}

    depth(key, children)
    subtree = doc.subtree(name)
    for child, tag in doc.links.items():
        if child in subtree:
            base = snapshot(store, tag[1], tag[2], child, {})
            overrides(base, doc, child)


def refresh(store, key, request):
    data, version = store.load(key)
    if version != request.get("version") or data["schema"] != 2:
        raise ValueError("组合预制体版本已改变，请重新打开预制体库。")
    # Rebase child paths relative to the original authoring file, even when
    # refreshing from a different level or after the authoring file was moved.
    origin = local(store.assets, store.assets, data["origin"])
    source = type(store)(store.app, origin)
    if source.root != store.root or source.assets != store.assets:
        raise ValueError("源关卡已不属于当前预制体库。")
    doc, nodes = entity(store.app, data["entity"])
    result = source.sync(doc, request.get("versions"))
    return source, Document(store.app, origin.with_name("Prefab.tnm"), result), nodes[0]["name"]


def publish(store, doc, changes):
    if not isinstance(changes, list) or len(changes) != 1 or not isinstance(changes[0], dict):
        raise ValueError("一次只能发布一个预制体。")
    request = changes[0]
    key = identifier(request.get("prefab"))
    head = store.path(key)
    head.parent.mkdir(exist_ok=True)
    with exclusive(head.parent):
        if request.get("op") == "sync_children":
            source, doc, name = refresh(store, key, request)
        elif "op" not in request:
            source, name = store, request.get("entity")
        else:
            raise ValueError("无效的预制体发布操作。")
        data, raw = source.capture(doc, name)
        if data["schema"] == 2:
            validate(source, key, data, doc, name)
        store.replace_head(head, key, request, raw)


def unpack(store, doc, name):
    """Remove the outer owner and restore direct child links at pinned revisions."""
    tag = doc.links[name]
    data, version = store.load(tag[1], tag[2])
    template, _ = entity(store.app, data["entity"])
    if not template.links:
        raise ValueError("当前实例没有嵌套预制体。")
    overrides(snapshot(store, tag[1], version, name, {}), doc, name)
    edits = [(*tag.span(), "")]
    for key, child in template.links.items():
        target = identifier(name + "__" + key)
        base = snapshot(store, child[1], child[2], target, {})
        overrides(base, doc, target)
        node = doc.get(target)
        at = node["body"]
        pad = indent(doc.text, node["start"]) + "    "
        text = doc.eol + pad + f"# @tenon-prefab {child[1]} {child[2]}"
        if not doc.text.startswith(doc.eol, at):
            text += doc.eol + pad
        edits.append((at, at, text))
    return splice(doc.text, edits).encode()


def dependencies(items):
    versions = {item["name"]: item["version"] for item in items}
    for item in items:
        pins = item.pop("pins")
        if not pins:
            continue
        item["children"] = [key for key, _ in pins]
        item["missing"] = sorted({key for key, _ in pins if key not in versions})
        item["outdated"] = sorted({key for key, v in pins if key in versions and versions[key] != v})
