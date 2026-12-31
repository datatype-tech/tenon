"""Exercise the bilingual landing pages and their generated download links without a deployment."""
from base64 import b64encode
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from urllib.parse import urljoin, urlsplit

from zipfile import ZipFile

from catalog import FEATURE, GAMES, LIBRARY
from check_offline import check
from check_pictures import check_pictures
import offline
import library
import lesson
from digests import sha256_file
from downloads import PLATFORMS, release, setup
from portal import collection
from stage import ARCHIVES, TEMPLATE


class Links(HTMLParser):
    def __init__(self, text, language):
        super().__init__()
        self.images = set()
        self.links = set()
        self.packages = set()
        self.language = ""
        self.feed(text)
        self.close()
        assert self.language == language, self.language

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "html":
            self.language = values.get("lang")
        if tag not in ("a", "img", "link"):
            return
        target = values["src" if tag == "img" else "href"]
        parts = urlsplit(target)
        assert not parts.scheme and not parts.netloc and ".." not in parts.path.split("/")
        if tag == "img":
            assert "alt" in values
            self.images.add(urljoin("/", target))
        elif tag == "a":
            self.links.add(target)
            if "download" in values:
                self.packages.add(target)


def pages(packages):
    for english, language in ((False, "zh-CN"), (True, "en")):
        main = Links(collection(english), language)
        sizes = {game.project: (i + 1) << 20 for i, game in enumerate(GAMES)}
        source = collection(english, sizes)
        with_games = Links(source, language)
        expected = {"/downloads/" + game.archive for game in GAMES}
        project = {"/downloads/" + lesson.ARCHIVE + suffix for suffix in ("", ".sha256")}
        assert main.packages == project and with_games.packages == expected | project
        assert lesson.GAME.route + ("?lang=en" if english else "?lang=zh") in main.links
        assert with_games.links == main.links | expected
        assert all(f"{size >> 20}.0 MiB" in source for size in sizes.values())
        page = Links(collection(english, sizes, library_size=90 << 20), language)
        assert page.packages == expected | project | {"/downloads/" + LIBRARY}
        local = Links(collection(english, offline=True), language)
        assert {g.play(english, True) for g in GAMES} <= local.links
        assert not local.packages and all(not a.startswith("/") for a in local.links)
        assert {"/assets/" + g.image for g in GAMES} <= local.images
        buttons = Links(setup(english, packages, "0.4.0"), language)
        home, other = ("/en.html", "/") if english else ("/", "/en.html")
        guide, alternate = ("/setup-en.html", "/setup.html") if english else ("/setup.html", "/setup-en.html")
        assert {other, guide, FEATURE.editor(english), "/gallery.html"} <= main.links
        assert {home, alternate, FEATURE.editor(english), "/gallery.html"} <= buttons.links
        assert len(GAMES) == len({item.project for item in GAMES}) == 13
        assert {item.link(english) for item in GAMES} <= main.links
        assert {item.editor(english) for item in GAMES} <= main.links
        assert {"/" + item.image for item in GAMES} <= main.images
        suffix = "-English.png" if english else ".png"
        assert buttons.images == {"/mark.svg", "/Tenon-Setup" + suffix, "/Tenon-Projects" + suffix}
        assert buttons.images - {"/mark.svg"} <= buttons.links
        for choices in (["windows"], ["folders"], ["bid"], ["titles"], ["library"],
                        ["windows", "folders", "bid", "titles", "library"]):
            extended = Links(setup(english, packages, "0.4.0", choices), language)
            extra = {"/Tenon-Setup-" + name.title() + suffix for name in choices}
            assert extended.images == buttons.images | extra
            assert extended.links == buttons.links | extra
        expected = {"/downloads/" + f.name for _, app, digest in packages for f in (app, digest)}
        assert buttons.packages == expected and len(expected) == 4


def routes():
    """Fail before building installers if any game route or editor download is missing."""
    text = Path(__file__).with_name("routes.conf").read_text()
    assert TEMPLATE in text
    rule = next(line.split()[2] for line in text.splitlines() if line.startswith("location ~ ^/downloads/"))
    for game in GAMES:
        name = "/downloads/" + game.archive
        assert re.fullmatch(rule, name) and re.fullmatch(rule, name + ".sha256")
        assert not re.fullmatch(rule, name + ".tmp")
    assert re.fullmatch(rule, "/downloads/" + LIBRARY)
    assert re.fullmatch(rule, "/downloads/" + LIBRARY + ".sha256")
    assert not re.fullmatch(rule, "/downloads/Tenon-Unknown-Offline.zip")
    for suffix in ("", ".sha256"):
        assert re.fullmatch(rule, "/downloads/" + lesson.ARCHIVE + suffix)
    expected = {game.project for game in GAMES if game.route != "/play/"}
    assert expected - {"motion"} <= set(ARCHIVES)
    groups = re.findall(r"\(\?:([a-z]+(?:\|[a-z]+){3,})\)", text)
    play = [group for group in groups if "crossing" in group and "starter" not in group]
    assert len(play) == 3
    for group in play:
        names = group.split("|")
        assert len(names) == len(expected) and set(names) == expected, group


def archive_test(base, src):
    """Keep the download independent of the order in which a site is built."""
    for game in GAMES[1:]:
        offline.pack(game, src, base / "downloads")
    for name in library.ART:
        (base / name).write_bytes(name.encode())
    archive = base / "downloads" / LIBRARY
    assert library.bundle(base, archive) > 0
    library.audit(base, archive)
    other = base / LIBRARY
    library.bundle(base, other)
    assert archive.read_bytes() == other.read_bytes()
    with ZipFile(archive, "a") as package:
        package.writestr("unexpected.txt", "modified")
    try:
        library.verify(base, archive)
    except ValueError:
        return
    raise AssertionError("Accepted extra files in the collection")


def check_download(base):
    """Build the real runtime around a tiny payload, including streamed and bundled data."""
    root = base / "player"
    root.mkdir()
    runtime = offline.PACKER.parent
    for name in (runtime / "web-files.txt").read_text().splitlines():
        (root / name).write_bytes((runtime / "web" / name).read_bytes())
    module = b"\0asm\1\0\0\0"
    (root / "game.wasm").write_bytes(module)
    (root / "licenses").mkdir()
    (root / "licenses/notice.txt").write_text("notice < & >")
    blocks = {b"game-data": ".tnb", b"mesh-data": ".tpg"}
    (root / "pages").mkdir()
    with (root / "pages/index.txt").open("w") as index:
        for data, suffix in blocks.items():
            name = sha256(data).hexdigest() + suffix
            index.write(name + "\n")
            (root / "pages" / name).write_bytes(data)
    out = base / "downloads"
    copy = base / "again"
    assert offline.pack(FEATURE, root, out) == offline.pack(FEATURE, root, copy)
    archive = out / FEATURE.archive
    assert not (root / "offline.html").exists() and archive.read_bytes() == (copy / FEATURE.archive).read_bytes()
    check(out, FEATURE)
    with ZipFile(archive) as z:
        html = z.read("Tenon-Meridian.html")
        assert b"notice &lt; &amp; &gt;" in html and b64encode(module) in html
        for data in blocks:
            assert b"tenon-block-" + sha256(data).hexdigest().encode() in html and b64encode(data) in html
    archive_test(base, root)
    archive.write_bytes(b"damaged")
    try:
        check(out, FEATURE)
    except ValueError as e:
        assert "checksum" in str(e)
    else:
        raise AssertionError("Accepted a damaged offline game")


def check_portal():
    check_pictures()
    routes()
    with TemporaryDirectory(prefix="tenon-pages-") as work:
        folder = Path(work)
        check_download(folder)
        for name in PLATFORMS.values():
            target = folder / ("Tenon-Setup-" + name)
            target.write_bytes(name.encode())
            sidecar = folder / (target.name + ".sha256")
            sidecar.write_text(sha256_file(target).hexdigest() + "  " + target.name + "\n")
        pages(list(release(folder)))
        target.write_bytes(b"incomplete transfer")
        try:
            list(release(folder))
        except ValueError:
            pass
        else:
            raise AssertionError("mismatched setup package accepted")
    print(f"Portal navigation, languages, {len(GAMES)} games, editor and checksums OK")


if __name__ == "__main__":
    check_portal()
