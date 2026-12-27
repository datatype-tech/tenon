"""Bundle an already staged web release as one offline HTML file."""
import base64
from html import escape
from pathlib import Path
import re
import sys

import chunks


def url(kind, data):
    return "data:" + kind + ";base64," + base64.b64encode(data).decode("ascii")


def bundle(root):
    names = Path(__file__).with_name("web-files.txt").read_text().splitlines()
    assets = {}
    for name in names:
        path = root / name
        if path.is_symlink() or not path.is_file() or path.name != name:
            raise ValueError(f"Missing web runtime asset {name}")
        assets[name] = path.read_bytes()
    modules = {}
    # The SDK host uses only relative static imports. Rewrite those specifiers
    # to self-contained ES modules. The linker never parses game or user code.
    def module(name, stack=()):
        if name not in assets:
            raise ValueError(f"Web modules must be self-contained, missing {name}")
        if name in stack:
            raise ValueError("Circular web runtime import")
        if name not in modules:
            def replace(match):
                return match[1] + module(match[2], stack + (name,)) + match[3]
            source = re.sub(r"""^(import\s+.+?\s+from\s+['"])\./([\w-]+\.js)(['"];)""",
                            replace, assets[name].decode(), flags=re.MULTILINE)
            if re.search(r"""^import\s+(?!.*from\s+['"]data:)""", source, re.MULTILINE):
                raise ValueError(f"Expected self-contained imports in {name}")
            modules[name] = url("text/javascript", source.encode())
        return modules[name]

    html = assets["index.html"].decode()
    html = html.replace('"player.js"', '"' + module("player.js") + '"')
    for name, data in assets.items():
        if name.endswith((".css", ".svg")):
            mime = "text/css" if name.endswith(".css") else "image/svg+xml"
            html = html.replace('"' + name + '"', '"' + url(mime, data) + '"')
    closing = list(re.finditer(r"</body\s*>", html, re.I))
    if not closing:
        raise ValueError("Web template missing </body>")
    closing = closing[-1]
    head, end = html[:closing.start()], html[closing.end():]
    with (root / "offline.html").open("x", encoding="utf8") as out:
        out.write(head)
        for part in chunks.files(root):
            out.write(f'<script type="application/octet-stream" id="tenon-block-{part.stem}">')
            out.write(base64.b64encode(part.read_bytes()).decode("ascii"))
            out.write("</script>\n")
        out.write('<script type="application/octet-stream" id="tenon-wasm">')
        with (root / "game.wasm").open("rb") as wasm:
            # Full chunks must end at a multiple of three bytes.
            for block in iter(lambda: wasm.read(3 * 1024 * 1024), b""):
                out.write(base64.b64encode(block).decode("ascii"))
        out.write("</script>\n<template id=\"tenon-licenses\"><pre>\n")
        for path in sorted((root / "licenses").glob("*.txt")):
            out.write(escape(path.name + "\n" + path.read_text(errors="replace") + "\n"))
        out.write("</pre></template>\n</body>" + end)


if __name__ == "__main__":
    bundle(Path(sys.argv[1]))
