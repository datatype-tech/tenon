"""Compose a project-owned page around the versioned Tenon player."""
import base64
from html.parser import HTMLParser
from pathlib import Path
import re
import shutil

_TYPES = {
    "ttf": "font/ttf", "otf": "font/otf", "woff": "font/woff", "woff2": "font/woff2",
    "png": "image/png", "webp": "image/webp", "jpg": "image/jpeg", "jpeg": "image/jpeg",
    "avif": "image/avif", "svg": "image/svg+xml",
}
_ASSET = re.compile(r"\{\{TENON_ASSET:([^{}\r\n]+)\}\}")
_HEAD = "{{TENON_HEAD}}"
_PLAYER = "{{TENON_PLAYER}}"


def _read(path):
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise ValueError(f"Expected a local file at {path}")
    return path.read_text(encoding="utf-8-sig") if path.exists() else None


def _expand(project, text):
    def asset(match):
        name = match[1].strip()
        parts = name.split("/")
        kind = _TYPES.get(Path(name).suffix.lower()[1:])
        if not kind or "\\" in name or any(p in ("", ".", "..") for p in parts):
            raise ValueError(f"Invalid web asset: {name!r}")
        path = project / "assets" / name
        if path.resolve() != path.absolute() or not path.is_file():
            raise ValueError(f"Missing or linked web asset: {name!r}")
        return "data:" + kind + ";base64," + base64.b64encode(path.read_bytes()).decode("ascii")
    return _ASSET.sub(asset, text)


class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.ids = set()
        self.head = self.body = self.title = False
        self.section = ""
        self.feed(text)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag in ("head", "body"):
            self.section = tag
        elif tag == "title" and self.section == "head":
            self.title = True
        name = dict(attrs).get("id")
        if name:
            if name in self.ids or name == "tenon-wasm":
                raise ValueError(f"tenon.web.html: duplicate or reserved id {name!r}")
            self.ids.add(name)

    def handle_endtag(self, tag):
        if tag == self.section:
            self.section = ""

    def handle_data(self, data):
        if self.section == "head" and _HEAD in data:
            self.head = True
        if self.section == "body" and _PLAYER in data:
            self.body = True


def compose(template, default):
    parsed = Page(template)
    if not parsed.head or template.count(_HEAD) != 1:
        raise ValueError(f"tenon.web.html: place {_HEAD} once in <head>")
    if not parsed.body or template.count(_PLAYER) != 1 or not re.search(r"</body\s*>", template, re.I):
        raise ValueError(f"tenon.web.html: place {_PLAYER} once inside <body>...</body>")
    head = default.split("<head>", 1)[1].split("</head>", 1)[0].strip()
    player = default.split("<body>", 1)[1].split("</body>", 1)[0].strip()
    if parsed.title:
        head = head.replace("<title>Tenon</title>", "")
    text = template.replace(_HEAD, head).replace(_PLAYER, player)
    result = Page(text)
    if not Page(default).ids <= result.ids:
        raise ValueError("tenon.web.html: player markup was not parsed")
    return text


def stage(sdk, project, out):
    for name in (sdk / "portable/web-files.txt").read_text().splitlines():
        source = sdk / "portable/web" / name
        if Path(name).name != name or not source.is_file() or source.is_symlink():
            raise ValueError(f"Missing web runtime file {name}")
        shutil.copyfile(source, out / name)
    # Never scan arbitrary project files or execute a game's web code here.
    for ext, dest in (("html", "index.html"), ("css", "theme.css"), ("js", "theme.js")):
        text = _read(project / ("tenon.web." + ext))
        if text is None:
            continue
        path = out / dest
        base = path.read_text(encoding="utf-8")
        text = _expand(project, text)
        merged = compose(text, base) if ext == "html" else base + "\n" + text + "\n"
        path.write_text(merged, encoding="utf-8")
