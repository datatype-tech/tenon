"""Verify the SDK manual's local links, including anchors and the translated entry points."""
from pathlib import Path
import re
import sys
import unicodedata
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
LINK = re.compile(r"(?<!!)\[[^\]\n]*\]\(([^()\s]+)(?:\s+[^)]+)?\)")
HEADING = re.compile(r"^#{1,6} +(.+?) *#* *$")


def lines(path):
    fence = None
    for i, row in enumerate(path.read_text(encoding="utf8").splitlines(), 1):
        stripped = row.lstrip()
        if fence is not None:
            if stripped.startswith(fence):
                fence = None
        elif stripped.startswith(("~~~", chr(96) * 3)):
            fence = stripped[:3]
        else:
            yield i, row


def slugs(path):
    seen = set()
    for _, row in lines(path):
        heading = HEADING.fullmatch(row)
        if not heading:
            continue
        text = LINK.sub(lambda m: m[0].split("]")[0][1:], heading[1]).lower()
        token = "".join(c for c in text if c in "_- " or unicodedata.category(c)[0] not in "PS")
        slug, index = token.replace(" ", "-"), 0
        result = slug
        while result in seen:
            index += 1
            result = f"{slug}-{index}"
        seen.add(result)
    return seen


def main():
    docs = sorted(ROOT.glob("*.md")) + sorted((ROOT / "guides").rglob("*.md"))
    docs.extend(sorted((ROOT / "editor").rglob("README.md")))
    headers = {doc: slugs(doc) for doc in docs}
    count = errors = 0
    for doc in docs:
        for n, row in lines(doc):
            for address in LINK.finditer(row):
                url = urlsplit(address[1])
                if url.scheme or url.netloc:
                    continue
                dest = (doc.parent / unquote(url.path)).resolve() if url.path else doc
                count += 1
                if not dest.is_relative_to(ROOT) or not dest.exists():
                    error = "missing path"
                elif dest in headers and url.fragment and unquote(url.fragment) not in headers[dest]:
                    error = "missing heading"
                else:
                    continue
                errors += 1
                print(f"{doc.relative_to(ROOT)}:{n} {error} {address[1]}")
    print(f"Checked {count} local links across {len(docs)} documents, {errors} errors")
    return int(errors > 0)


if __name__ == "__main__":
    sys.exit(main())
