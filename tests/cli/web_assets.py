"""Make the shipped web shell self-contained, even on builders without a browser."""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[2] / "portable"
names = (root / "web-files.txt").read_text().splitlines()
assert len(names) == len(set(names)) and "index.html" in names
assert all(re.fullmatch(r"[a-zA-Z0-9_-]+[.](js|css|html|svg)", name) for name in names)
reached = set()
pending = {"index.html"}
while pending:
    item = pending.pop()
    if item in reached:
        continue
    assert item in names, f"{item} missing from the web package"
    reached.add(item)
    text = (root / "web" / item).read_text(encoding="utf-8")
    imports = re.findall(r"""(?:from\s*|import\s*\(?\s*|src=|href=)['"](?:[.]/)?([\w.-]+)['"]""", text)
    pending.update(imports)
    pending.update(re.findall(r"""new Worker\(new URL\(['"][.]/([\w.-]+)['"]""", text))
assert set(names) == reached, f"Unused resources: {set(names) - reached}"

# Exercise markup injection independently of the compiler and the browser.
import sys
import tempfile
sys.path.insert(0, str(root))
from webpage import stage

with tempfile.TemporaryDirectory() as temp:
    project = Path(temp)
    out = project / "web"
    out.mkdir()
    stage(root.parent,project,out)
    for name in names:
        assert (out / name).read_bytes() == (root/"web"/name).read_bytes()
    template = project / "tenon.web.html"
    good = (root.parent/"templates/web/tenon.web.html").read_text()
    template.write_text(good)
    assets = project / "assets"
    assets.mkdir()
    (assets / "标题.ttf").write_bytes(b"Hello")
    style = project / "tenon.web.css"
    style.write_text('@font-face{src:url("{{TENON_ASSET:标题.ttf}}")}')
    stage(root.parent,project,out)
    html = (out/"index.html").read_text()
    assert html.count('<title>') == 1 and 'Atelier' in html and 'id="tenon-game"' in html
    assert 'data:font/ttf;base64,SGVsbG8=' in (out/"theme.css").read_text()

    def reject():
        try:
            stage(root.parent,project,out)
        except ValueError:
            return
        raise AssertionError("invalid template succeeded")

    for bad in (good.replace("{{TENON_HEAD}}",""), good.replace("{{TENON_PLAYER}}","<!-- {{TENON_PLAYER}} -->"),
                good.replace("<body>",'<body id="tenon-game">'), good+good,
                good.replace("<body>",'<body id="tenon-wasm">')):
        template.write_text(bad)
        reject()
    template.write_text(good)
    (assets / "link.ttf").symlink_to(assets / "标题.ttf")
    for item in ("../outside.ttf", "/a.ttf","link.ttf","boot.js","unknown.png","bad//file.png"):
        style.write_text("{{TENON_ASSET:"+item+"}}")
        reject()
    style.unlink()
    template.unlink()
    template.symlink_to(root/"web/index.html")
    reject()
