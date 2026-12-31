"""Verify that a public release serves the exact files from the staged directory."""
import argparse
from hashlib import sha256
from digests import sha256_file
from http.client import HTTPSConnection, HTTPConnection
from pathlib import Path
from urllib.parse import urlsplit, quote

from catalog import GAMES


def verify(folder, url):
    site = urlsplit(url)
    if (site.path not in {"", "/"} or site.query or site.fragment or
            site.scheme != "https" and not (site.scheme == "http" and site.hostname == "127.0.0.1")):
        raise ValueError("Use the HTTPS site root or an HTTP loopback server")
    connection = HTTPSConnection if site.scheme == "https" else HTTPConnection
    client = connection(site.hostname, site.port, timeout=60)
    items = 0
    size = 0
    try:
        for path in sorted(folder.rglob("*")):
            if not path.is_file():
                continue
            encoded = path.suffix == ".gz" and path.with_suffix("").suffix in (".tnb", ".wasm", ".js", ".css", ".json")
            file = path.with_suffix("") if encoded else path
            name = file.relative_to(folder).as_posix()
            target = "/" + name.removesuffix("index.html") if path.name == "index.html" else "/" + name
            client.request("GET", quote(target), headers={"Accept-Encoding": "gzip" if encoded else "identity"})
            reply = client.getresponse()
            if reply.status != 200:
                raise ValueError(f"HTTP {reply.status} for {target}")
            if name.endswith(".zip") and reply.getheader("Content-Type", "").split(";")[0] not in (
                    "application/zip", "application/octet-stream"):
                raise ValueError(f"Incorrect ZIP response for {target}")
            if name.startswith("downloads/") and reply.getheader("Content-Disposition") != "attachment":
                raise ValueError(f"Incorrect download disposition for {target}")
            if target in [g.route for g in GAMES] + ["/editor/", "/editor/game/"]:
                if (reply.getheader("Cross-Origin-Opener-Policy") != "same-origin" or
                        reply.getheader("Cross-Origin-Embedder-Policy") != "require-corp"):
                    raise ValueError(f"Missing isolation headers for {target}")
            if encoded and (reply.getheader("Content-Encoding") != "gzip" or
                            "accept-encoding" not in reply.getheader("Vary", "").lower()):
                raise ValueError(f"Missing compressed representation for {target}")
            immutable = file.suffix == ".tnb" or file.parent.name in ("runtime", "resources", "covers") and len(file.stem) == 64
            if immutable and "immutable" not in reply.getheader("Cache-Control", ""):
                raise ValueError(f"Missing content-addressed cache policy for {target}")
            if file.suffix == ".webp" and reply.getheader("Content-Type") != "image/webp":
                raise ValueError(f"Missing cover MIME type for {target}")
            if file.suffix == ".wasm" and reply.getheader("Content-Type") != "application/wasm":
                raise ValueError(f"Missing WebAssembly MIME type for {target}")
            received = sha256()
            while data := reply.read(1 << 20):
                size += len(data)
                received.update(data)
            if received.digest() != sha256_file(path).digest():
                raise ValueError(f"Published bytes differ for {target}")
            items += 1
    finally:
        client.close()
    print(f"Compared {items} files, {size} bytes from {url}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("url")
    args = parser.parse_args()
    verify(args.folder, args.url)
