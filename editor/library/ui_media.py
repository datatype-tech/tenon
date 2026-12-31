"""File references in the game overlay and relative audio cues in a timeline."""
import json
from pathlib import Path

from .dependencies import read
from .document import local
from .recipes import unique

HUD = Path("assets/tenon.hud.json")


def authored(name):
    return name == HUD or name.name.endswith(".film.json")


def items(name, doc):
    if not isinstance(doc, dict):
        raise ValueError(f"{name} 应为对象")
    if name == HUD:
        for key in ("latin", "han"):
            if doc.get(key, "") != "":
                yield doc, key, key, ""
        widgets = doc.get("widgets")
        if not isinstance(widgets, list) or len(widgets) > 64:
            raise ValueError(f"{name} 控件列表无效")
        for widget in widgets:
            if not isinstance(widget, dict):
                raise ValueError(f"{name} 应为控件对象")
            if widget.get("type") == "image":
                if "src" not in widget or not isinstance(widget.get("id"), str):
                    raise ValueError(f"{name} 图片需要 src 和 id")
                yield widget, "src", "src", widget["id"]
    else:
        for label in ("speech", "music", "effects", "ambience"):
            cues = doc.get(label, [])
            if not isinstance(cues, list):
                raise ValueError(f"{name} 的音轨列表无效")
            for cue in cues:
                if not isinstance(cue, list) or len(cue) < 2 or type(cue[0]) not in (int, float):
                    raise ValueError(f"{name} 的片段无效 · {label}")
                yield cue, 1, label, str(cue[0]) + " s"


def checked(value, tag):
    font = tag in ("latin", "han")
    audio = tag in ("speech", "music", "effects", "ambience")
    formats = (".ttf", ".otf") if font else (".wav", ".ogg") if audio else (".png", ".jpg", ".jpeg")
    if (not isinstance(value, str) or not value.lower().endswith(formats) or
            len(value.encode()) > (1024 if audio else 512) or
            any(part in ("", ".", "..") for part in value.split("/")) or
            any(c in ":\\" or ord(c) < 32 or ord(c) == 127 for c in value)):
        raise ValueError(f"{tag} 需要当前目录内的有效资源路径")
    return value


def index(graph, file):
    name = file.relative_to(graph.root)
    if not authored(name):
        return
    doc = json.loads(read(file), object_pairs_hook=unique)
    for row, field, tag, entity in items(name, doc):
        path = local(file.parent, file.parent, checked(row[field], tag))
        graph.link(file, path, tag, name=entity)


def rewrite(view, name):
    doc = json.loads(read(view.root / name), object_pairs_hook=unique)
    changed = False
    for row, field, tag, _ in items(name, doc):
        before = checked(row[field], tag)
        after = view.relative(name, before)
        if after != before:
            row[field] = checked(after, tag)
            changed = True
    if changed:
        text = json.dumps(doc, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
        if name == HUD and len(text.encode()) > 131072:
            raise ValueError("改名后的游戏界面超过 128 KiB")
        view.write(view.after(name), text.encode())
