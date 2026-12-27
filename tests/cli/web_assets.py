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
assert set(names) == reached, f"Unused resources: {set(names) - reached}"
