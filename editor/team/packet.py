"""A deterministic, content-addressed archive. Never extract member names onto disk."""
import json
import os
import re
import tempfile
import zipfile
import zlib

from ide import files
from .storage import MAX_BUNDLE, MAX_PATHS, PINNED, unique

FORMAT = "tenon-team-1"
INDEX = "changes.json"
MAX_INDEX = 16 << 20
WIRE_LIMIT = MAX_BUNDLE + MAX_INDEX + (16 << 20)
ID = re.compile("[0-9a-f]{64}")


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode()


def title(text):
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 120 or not text.isprintable():
        raise ValueError("请输入 1 到 120 个可显示字符作为说明")
    return text.strip()


def identity(data):
    return files.digest(data) if data is not None else None


class Bundle:
    def __init__(self, role, label):
        self.role = role
        self.label = title(label)
        self.rows = {}
        self.payload = {}
        self.total = 0

    def include(self, data):
        digest = identity(data)
        if data is not None and digest not in self.payload:
            self.total += len(data)
            if self.total > MAX_BUNDLE or len(data) > files.UPLOAD_LIMIT:
                raise ValueError("协作包最多 256 MiB，单文件最多 128 MiB")
            self.payload[digest] = data
        return digest

    def index(self):
        return {"format": FORMAT, "type": self.role, "label": self.label,
                "files": [[k, *v] for k, v in sorted(self.rows.items())],
                "objects": sorted(self.payload)}

    def check(self):
        base = self.role == "base"
        if not self.rows or len(self.rows) > (60000 if base else MAX_PATHS):
            raise ValueError("协作包为空或变化超过 2048 项")
        unique(self.rows)
        referenced = set()
        expanded = 0
        for name, (old, new) in self.rows.items():
            for digest in (old, new):
                if digest is not None:
                    if not isinstance(digest, str) or not ID.fullmatch(digest):
                        raise ValueError("文件摘要无效")
                    referenced.add(digest)
            if old == new or (base and old is not None) or (name in PINNED and new is None):
                raise ValueError(f"无效的变更或删除工程入口 · {name}")
            if not base and new:
                if new not in self.payload:
                    raise ValueError(f"包内缺少文件 · {name}")
                expanded += len(self.payload[new])
                if expanded > MAX_BUNDLE:
                    raise ValueError("展开的文件合计超过 256 MiB")
        if self.payload.keys() - referenced:
            raise ValueError("包中存在未引用的内容")

    def write(self, path):
        """Publish a complete archive without replacing an existing export."""
        self.check()
        index = encode(self.index())
        if len(index) > MAX_INDEX:
            raise ValueError("协作包索引过大")
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=path.parent) as stream:
            with zipfile.ZipFile(stream, "w") as output:
                def put(name, data):
                    entry = zipfile.ZipInfo(name)
                    entry.compress_type = zipfile.ZIP_DEFLATED
                    output.writestr(entry, data)
                put(INDEX, index)
                for key, data in sorted(self.payload.items()):
                    put(key, data)
            stream.flush()
            if stream.tell() > WIRE_LIMIT:
                raise ValueError("协作包超出传输限制")
            os.fsync(stream.fileno())
            os.link(stream.name, path)


def unpack(archive, role):
    items = archive.infolist()
    names = {item.filename for item in items}
    if (len(names) != len(items) or INDEX not in names or len(names) > 60001 or
            archive.getinfo(INDEX).file_size > MAX_INDEX or
            sum(item.file_size for item in items if item.filename != INDEX) > MAX_BUNDLE):
        raise ValueError("协作包大小、条目或索引无效")
    for item in items:
        if (item.flag_bits & 1 or item.compress_type not in {0, 8} or
                item.file_size > files.UPLOAD_LIMIT or item.orig_filename != item.filename):
            raise ValueError("不支持的协作包条目")
    raw = archive.read(INDEX)
    spec = json.loads(raw.decode("utf-8"))
    if not isinstance(spec, dict) or spec.get("format") != FORMAT or spec.get("type") != role:
        raise ValueError("协作包格式不匹配")
    bundle = Bundle(role, spec.get("label"))
    rows = spec.get("files")
    if not isinstance(rows, list):
        raise ValueError("协作包缺少文件列表")
    for row in rows:
        if not isinstance(row, list) or len(row) != 3 or not isinstance(row[0], str):
            raise ValueError("协作包索引无效")
        name, old, new = row
        bundle.rows[name] = old, new
    for key in sorted(names - {INDEX}):
        if not ID.fullmatch(key) or bundle.include(archive.read(key)) != key:
            raise ValueError("协作包内容与摘要不一致")
    if raw != encode(bundle.index()):
        raise ValueError("协作包索引不是规范格式")
    bundle.check()
    return bundle


def read(path, role="change"):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > WIRE_LIMIT:
        raise ValueError("请选择有效的协作包")
    try:
        with zipfile.ZipFile(path) as archive:
            return unpack(archive, role)
    except (zipfile.BadZipFile, RuntimeError, zlib.error, EOFError, NotImplementedError) as error:
        raise ValueError("协作包损坏或版本不支持") from error
