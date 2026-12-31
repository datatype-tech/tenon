"""Static file references beyond TML. Never follow a network URI or run project code."""
import json
from pathlib import Path
import re
import struct
from urllib.parse import unquote

SDK = Path(__file__).resolve().parents[2] / "samples"
MAX_TEXT = 16 * 1024 * 1024
TOKEN = re.compile(r'\{\{TENON_ASSET:([^}\r\n]+)}}')
LITERAL = re.compile(r'//[^\r\n]*|/\*[\s\S]*?\*/|"(?:[^"\\\r\n]|\\.)*"')
PATH = re.compile(r"[^\n\r]+[.](?:tnm|tnw|gltf|glb|hdr|tgi|tvg|tvt|tnav|tnam|tnfx|terrain\.json|physics\.json|rig\.json|material\.json|png|jpeg|jpg|wav|ogg|flac|mp3|ttf|otf|webp|bin)$", re.I)


def read(path):
    if path.stat().st_size > MAX_TEXT:
        raise ValueError("索引文本超过 16 MiB。")
    return path.read_bytes().decode("utf-8-sig")


def model_document(file):
    """Read only the glTF JSON, leaving potentially large binary buffer chunks on disk."""
    if file.suffix.lower() == ".glb":
        with file.open("rb") as f:
            header = f.read(20)
            if len(header) != 20:
                raise ValueError("GLB 头不完整。")
            magic, version, size, count, tag = struct.unpack("<4sIII4s", header)
            if (magic != b"glTF" or version != 2 or tag != b"JSON" or size != file.stat().st_size or
                    count > MAX_TEXT or count + 20 > size or count % 4):
                raise ValueError("GLB JSON 区块无效或过大。")
            data = json.loads(f.read(count))
    else:
        data = json.loads(read(file))
    if not isinstance(data, dict):
        raise ValueError("glTF 文档无效。")
    return data


def gltf(file):
    data = model_document(file)
    for key in ("buffers", "images"):
        if not isinstance(data.get(key, []), list):
            raise ValueError(f"glTF {key} 无效。")
        for i, item in enumerate(data.get(key, [])):
            if not isinstance(item, dict):
                raise ValueError(f"glTF {key}[{i}] 无效。")
            if "uri" not in item:
                continue
            value = item["uri"]
            if not isinstance(value, str):
                raise ValueError(f"glTF {key}[{i}].uri 无效。")
            if not value.startswith("data:"):
                yield f"{key}[{i}].uri", unquote(value, errors="strict")


def literals(file):
    text = read(file)
    for match in LITERAL.finditer(text):
        if not match[0].startswith('"'):
            continue
        try:
            name = json.loads(match[0])
        except ValueError:
            continue
        if PATH.fullmatch(name):
            yield name.removeprefix("/").removeprefix("assets/"), text.count("\n", 0, match.start())+1


def builtin(name, level):
    asset = name.removeprefix("builtin:")
    if asset not in ("Courier", "Sentry", "Beacon", "Gate", "Bridge", "Watchtower", "Crate", "Lantern"):
        raise ValueError(f"未知的内置模型 {asset}")
    if level not in (0, 1, 2):
        raise ValueError("无效的模型细节层级。")
    folder = "characters" if asset == "Courier" else "props"
    return f"library/{folder}/{asset}" + (f"_L{int(level)}" if level else "") + ".glb"
