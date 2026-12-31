"""Test Web pack staging without a browser, a driver or an external host."""
from gzip import decompress
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import re

from bundles import encode, shared
from runtime import compact


def payload(game, data):
    pages = game / "pages"
    pages.mkdir(parents=True)
    names = []
    for block, extension in data:
        name = sha256(block).hexdigest() + "." + extension
        (pages / name).write_bytes(block)
        names.append(name)
    (pages / "index.txt").write_text("".join(name + "\n" for name in names))
    return names


def reject(game):
    try:
        shared(root, game, html)
    except ValueError:
        return
    raise AssertionError(f"Unexpected acceptance of {game}")


def verify_player(root, game):
    """Both root and nested players must share content-addressed modules and resolve their own Wasm."""
    head = '<link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css">'
    entry = head + '<script type="module" src="player.js"></script>'
    assert compact(None, root, game, entry) == entry
    exe = os.getenv("TENON_ESBUILD")
    if not exe:
        return
    pages = []
    for location in (root, game):
        (location / "player.js").write_text('self.player = new URL("./game.wasm", import.meta.url)')
        (location / "a.css").write_text("body {color: blue}")
        (location / "b.css").write_text("body {color: green}")
        pages.append(compact(exe, root, location, entry))
    assert pages[0] == pages[1] and "player.js" not in pages[0]
    assets = re.findall(r'/play/runtime/([a-f0-9]{64}\.(?:js|css))', pages[0])
    assert len(assets) == 2 and len(list((root / "runtime").iterdir())) == 2
    for name in assets:
        path = root / "runtime" / name
        data = path.read_bytes()
        assert sha256(data).hexdigest() == path.stem
        if name.endswith(".js"):
            assert b"document.baseURI" in data and b"import.meta.url" not in data
        else:
            assert b"green" in data
    for invalid in ("", head, entry * 2):
        try:
            compact(exe, root, game, invalid)
        except ValueError:
            continue
        raise AssertionError("Accepting unexpected game layout")


with TemporaryDirectory(prefix="tenon-web-assets-") as dest:
    root = Path(dest) / "play"
    html = "<html><head></head><body></body></html>"
    common = (b"Tenon" * 100000, "tnb")
    names = payload(root, [common, (b"garden", "tnb")])
    markup = shared(root, root, html)
    assert 'content="./bundles/"' in markup and markup.count('rel="preload"') == 2
    assert not (root / "pages").exists() and (root / "bundles" / names[0]).exists()
    game = root / "cloister"
    second = payload(game, [common, (b"stream", "tpg")])
    markup = shared(root, game, html)
    assert 'content="../bundles/"' in markup and markup.count('rel="preload"') == 1
    assert set(f.name for f in (root / "bundles").iterdir()) == set(names)
    assert (game / "pages/index.txt").read_text() == second[1] + "\n"
    assert (game / "pages" / second[1]).read_bytes() == b"stream"
    verify_player(root, game)
    packed = root / "game.wasm"
    packed.write_bytes(b"Wasm" * 10000)
    encode(root)
    for path in (packed, root / "bundles" / names[0]):
        assert decompress(path.with_suffix(path.suffix + ".gz").read_bytes()) == path.read_bytes()
    assert not (root / "bundles" / (names[1] + ".gz")).exists()
    bad = root / "invalid"
    payload(bad, [common])
    (bad / "pages" / names[0]).write_bytes(b"short")
    reject(bad)
    (bad / "pages/index.txt").write_text("")
    reject(bad)
    (bad / "pages/index.txt").write_text("../invalid\n")
    reject(bad)
