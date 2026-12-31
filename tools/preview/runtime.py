"""Reduce the number of browser requests in the published arcade without changing SDK exports."""
from hashlib import sha256
from pathlib import Path
import re
import subprocess


def compile_source(exe, cwd, kind, contents):
    flags = ["--format=esm", "--define:import.meta.url=document.baseURI"] if kind == "js" else []
    result = subprocess.run([str(exe), "--target=es2022", "--bundle", "--minify", "--legal-comments=inline",
                             "--loader=" + kind, *flags], cwd=cwd, input=contents,
                            stdout=subprocess.PIPE, timeout=60, check=True)
    if not result.stdout:
        raise ValueError(f"Empty player {kind} bundle")
    return result.stdout


def publish(root, kind, data):
    name = sha256(data).hexdigest() + "." + kind
    target = root / "runtime" / name
    target.parent.mkdir(exist_ok=True)
    if target.is_file():
        if target.read_bytes() != data:
            raise ValueError(f"Invalid player bundle at {target}")
    else:
        target.write_bytes(data)
    return "/play/runtime/" + name


def compact(exe, root, folder, page):
    """The module serves many URLs. Game, Worker and asset lookups use the owning page's directory."""
    if not exe:
        return page
    tool = Path(exe).resolve(strict=True)
    player = '<script type="module" src="player.js"></script>'
    sheets = re.findall(r'<link rel="stylesheet" href="([a-z0-9-]+\.css)">', page)
    if page.count(player) != 1 or not sheets:
        raise ValueError(f"Unknown player markup in {folder}")
    css = b"\n".join((folder / name).read_bytes() for name in sheets)
    style = publish(root, "css", compile_source(tool, folder, "css", css))
    code = publish(root, "js", compile_source(tool, folder, "js", b'import "./player.js";'))
    for i, name in enumerate(sheets):
        marker = f'<link rel="stylesheet" href="{name}">'
        page = page.replace(marker, f'<link rel="stylesheet" href="{style}">' if not i else "")
    return page.replace(player, f'<script type="module" src="{code}"></script>')
