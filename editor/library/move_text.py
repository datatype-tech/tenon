"""Authoring formats with paths beyond TML."""
import json
from pathlib import Path
import shutil
import struct
from urllib.parse import quote, unquote

from . import landscape, materials, rigs, ui_media
from .dependencies import LITERAL, MAX_TEXT, PATH, TOKEN, gltf, read
from .document import splice
from .partitions import entries as layers
from .recipes import MANIFEST, RECEIPT, load, records, unique


def encoded(data):
    return (json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()


def model(view, name):
    original = view.root / name
    if not any(view.relative(name, uri) != uri for _, uri in gltf(original)):
        return
    binary = name.suffix.lower() == ".glb"
    if binary:
        with original.open("rb") as stream:
            length = struct.unpack("<5I", stream.read(20))[3]
            doc = json.loads(stream.read(length), object_pairs_hook=unique)
    else:
        doc = json.loads(read(original), object_pairs_hook=unique)
    for group in ("buffers", "images"):
        for item in doc.get(group, []):
            if "uri" not in item or item["uri"].startswith("data:"):
                continue
            value = unquote(item["uri"], errors="strict")
            after = view.relative(name, value)
            if value != after:
                item["uri"] = quote(after, safe="/")
    if not binary:
        view.write(view.after(name), encoded(doc))
        return
    # Only rebuild the JSON chunk. Stream BIN and extension chunks unchanged.
    data = json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    data += b" " * (-len(data) % 4)
    size = original.stat().st_size - length + len(data)
    if len(data) > MAX_TEXT or size >= 1 << 32:
        raise ValueError(f"重写后的 GLB 过大 {name}")
    draft = view.work / view.after(name)
    draft.unlink()
    with draft.open("xb") as out, original.open("rb") as src:
        out.write(struct.pack("<4sIII4s", b"glTF", 2, size, len(data), b"JSON"))
        out.write(data)
        src.seek(20 + length)
        shutil.copyfileobj(src, out, length=1024 * 1024)
    shutil.copymode(original, draft)


def zones(view, name):
    original = view.root / name
    if name.suffix.lower() == ".json":
        if original.stat().st_size > MAX_TEXT:
            return
        try:
            doc = json.loads(read(original), object_pairs_hook=unique)
        except ValueError:
            return
        if (not isinstance(doc, dict) or doc.get("version") != 1 or not isinstance(doc.get("regions"), list)
                or any(not isinstance(row, dict) or not isinstance(row.get("name"), str)
                       or not str(row.get("level")).endswith(".tnm") for row in doc["regions"])):
            return
    else:
        doc = json.loads(read(original), object_pairs_hook=unique)
    changed = False
    parts = list(layers(doc.get("tiles", []), True))
    for row in doc["regions"]:
        parts.extend(layers(row.get("layers", [])))
    for row in parts:
        if "far" in row:
            new = view.relative(name, row["far"])
            if ".." in Path(new).parts:
                raise ValueError(f"区域资源必须保留在清单所在目录内 {name}")
            if row["far"] != new:
                changed = True
                row["far"] = new
    for row in [*doc["regions"], *parts]:
        if not isinstance(row, dict) or not isinstance(row.get("level"), str) or not row["level"].endswith(".tnm"):
            raise ValueError(f"无效的区域定义 {name}")
        if not isinstance(row.get("files", []), list):
            raise ValueError(f"无效的区域文件列表 {name}")
        entries = [row["level"], *row.get("files", [])]
        paths = [view.relative(name, value) for value in entries]
        if entries == paths:
            continue
        if any(".." in Path(p).parts for p in paths):
            raise ValueError(f"区域资源必须保留在清单所在目录内 {name}")
        changed = True
        row["level"] = paths[0]
        if "files" in row:
            row["files"] = paths[1:]
    if changed:
        content = encoded(doc)
        if name.suffix.lower() == ".tnw" and len(content) > 2**20:
            raise ValueError(f"重写后的区域清单过大 {name}")
        view.write(view.after(name), content)


def recipes(view):
    if Path(MANIFEST) not in view.start:
        return
    rules = load(view.root / MANIFEST, "rules")
    changed = False
    for row in rules:
        for field in ("source", "output"):
            after = str(view.after(Path(row[field])))
            if row[field] != after:
                row[field] = after
                changed = True
    if changed:
        view.write(Path(MANIFEST), encoded(dict(schema=1, rules=rules)))
    old = records(view.root)
    updated = {str(view.after(Path(name))): row for name, row in old.items()}
    if len(updated) != len(old):
        raise ValueError(f"{RECEIPT} 已存在目标记录")
    if updated != old:
        view.write(Path(RECEIPT), encoded(dict(schema=1, outputs=updated)))


def script(view, name, text, allow):
    edits = []
    for match in LITERAL.finditer(text):
        if not match[0].startswith('"'):
            continue
        try:
            value = json.loads(match[0])
        except ValueError:
            continue
        if not PATH.fullmatch(value):
            continue
        literal = value.removeprefix("/").removeprefix("assets/")
        old = Path("assets") / literal
        if old in view.lookup and str(old.relative_to("assets")) == literal:
            target = str(view.after(old).relative_to("assets"))
        elif literal in view.basenames and old not in view.start:
            if view.directory or view.new.parent != view.old.parent:
                raise ValueError(f"脚本只写了文件名，无法确定目录 {name} · {value}")
            target = view.new.name
        else:
            continue
        if not allow:
            line = text.count("\n", 0, match.start()) + 1
            raise ValueError(f"存在 Bid 字符串 {name}:{line} · {value}，请确认后用 --rewrite-literals")
        edits.append((*match.span(), json.dumps(value[:-len(literal)] + target, ensure_ascii=False)))
    return splice(text, edits), len(edits)


def rewrite(view, references, allow):
    recipes(view)
    count = 0
    for name in sorted(view.start):
        if name.parts[0] == view.old.parts[0] and name.suffix.lower() in (".glb", ".gltf"):
            model(view, name)
        if view.old.parts[0] == name.parts[0] == "assets" and name.suffix.lower() in (".tnw", ".json"):
            handler = next((h for h in (materials, rigs, landscape) if name.name.endswith(h.EXT)), None)
            if handler:
                handler.rewrite(view, name)
                continue
            if ui_media.authored(name):
                ui_media.rewrite(view, name)
            else:
                zones(view, name)
        if view.old.parts[0] != "assets":
            continue
        if name == Path("tenon.stream"):
            text = read(view.root / name)
            segments = []
            for line in text.splitlines(keepends=True):
                entry = line.strip().removeprefix("world ").strip()
                path = Path(entry)
                if entry.startswith("assets/") and view.after(path) != path:
                    line = line.replace(entry, str(view.after(path)))
                segments.append(line)
            changed = "".join(segments)
        elif name.name.startswith("tenon.web."):
            text = read(view.root / name)
            def token(m):
                path = Path("assets") / m[1]
                after = view.after(path)
                if path == after:
                    return m[0]
                return "{{TENON_ASSET:" + after.relative_to("assets").as_posix() + "}}"
            changed = TOKEN.sub(token, text)
        elif name.suffix == ".bid" and name in references:
            text = read(view.root / name)
            changed, edits = script(view, name, text, allow)
            count += edits
        else:
            continue
        if changed != text:
            view.write(view.after(name), changed.encode())
    return count
