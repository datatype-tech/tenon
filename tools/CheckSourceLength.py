#!/usr/bin/env python3
"""Fail when a first-party engine source file exceeds the file-size budget.

The legacy TML implementation predates the rule and is intentionally outside
this first pass; it must be split when it is next modified. This check covers
the library boundary, platform layer, render layer, tests and samples.
"""

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
DIRECTORIES = ("include", "core", "platform", "render", "mortis", "scene",
               "asset", "input", "world", "tests", "samples")
SUFFIXES = {".h", ".hpp", ".c", ".cpp"}
LIMIT = 300


def main() -> int:
    violations = []
    for directory in DIRECTORIES:
        base = ROOT / directory
        if not base.is_dir():
            continue
        for path in sorted(base.rglob("*")):
            if path.suffix not in SUFFIXES or not path.is_file():
                continue
            lines = sum(1 for _ in path.read_text(encoding="utf-8").splitlines())
            if lines > LIMIT:
                violations.append((path.relative_to(ROOT), lines))

    if violations:
        for path, lines in violations:
            print(f"{path}: {lines} lines (limit {LIMIT})")
        return 1
    print(f"all source files <= {LIMIT} lines")
    return 0


if __name__ == "__main__":
    sys.exit(main())
