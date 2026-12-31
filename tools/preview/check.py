"""Check the static render gallery locally, optionally with its published media."""
import argparse
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
import re


class Gallery(HTMLParser):
    def __init__(self):
        super().__init__()
        self.assets = set()
        self.apps = set()

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "video":
            assert {"src", "controls", "poster", "playsinline"} <= values.keys()
        if tag == "img":
            assert values.get("alt") and values.get("src")
        for field in ("href", "src", "poster"):
            item = values.get(field, "")
            if tag == "a" and field == "href" and item in {"/editor/", "/play/"}:
                self.apps.add(item)
                continue
            if item and item not in ("/", "preview.css") and not item.startswith("#"):
                assert re.fullmatch(r"Tenon-[-a-zA-Z0-9]+\.(mp4|png)", item), item
                self.assets.add(item)


def verify(folder):
    source = Path(__file__).parent
    page = Gallery()
    page.feed((source / "gallery.html").read_text())
    files = {name: digest for digest, name in
             (line.split() for line in (source / "media.sha256").read_text().splitlines())}
    assert page.apps == {"/editor/", "/play/"}
    assert files and page.assets == files.keys(), page.assets.symmetric_difference(files)
    if folder:
        for name in ("preview.css", "gallery.html"):
            assert (folder / name).read_bytes() == (source / name).read_bytes(), name
        for name, digest in files.items():
            assert sha256((folder / name).read_bytes()).hexdigest() == digest, name
    print(f"Gallery references {len(files)} original renders and clips")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, nargs="?", help="Published media directory")
    verify(parser.parse_args().folder)
