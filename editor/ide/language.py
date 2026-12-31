"""Check synchronized editor buffers with the project's Bid compiler. No script execution."""
import functools
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from .files import SDK, document, encode, locate, read, tree, valid

sys.path.insert(1, str(SDK))
from portable import manifest  # noqa: E402

MARK = re.compile(r"^(.+?):(\d+):(\d+): (error|warning|note): (.+)$", re.M)


def overlay(root, entries):
    if not isinstance(entries, list) or len(entries) > 128:
        raise ValueError("源文件列表无效")
    result = {}
    for item in entries:
        if not isinstance(item, dict):
            raise ValueError("需要脚本路径和文本")
        name = item.get("path")
        path = locate(root, name)
        if path.name != "bid.mod" and path.suffix != ".bid":
            raise ValueError("仅支持 Bid 源码")
        result[name] = encode(item.get("text"))
    return result


def stage(root, folder, drafts):
    # A private view prevents a failed check from rebinding the user's SDK.
    for item in tree(root):
        if item["kind"] == "dir":
            continue
        name = item["path"]
        if name != "bid.mod" and not name.endswith((".bid", "/bid.mod")):
            continue
        out = folder / name
        out.parent.mkdir(parents=True, exist_ok=True)
        data = drafts[name] if name in drafts else read(locate(root, name))
        if out.name == "bid.mod":
            lines = []
            for line in data.decode("utf-8-sig").splitlines():
                fields = line.split(maxsplit=3)
                if fields[:1] == ["require"] and len(fields) == 4 and fields[1] != "tenon":
                    ref = Path(os.path.abspath((root / name).parent / fields[-1]))
                    if not ref.is_relative_to(root):
                        fields[-1] = str(ref)
                        line = " ".join(fields)
                lines.append(line)
            data = ("\n".join(lines) + "\n").encode()
        out.write_bytes(data)
    manifest.bind(folder)


def parsed(folder, output):
    issues = []
    for match in MARK.finditer(output):
        source, row, col, severity, message = match.groups()
        path = Path(source)
        if path.is_absolute() and path.is_relative_to(folder):
            path = path.relative_to(folder)
        if path.is_absolute() and path.is_relative_to(SDK):
            path = Path(".tenon/sdk") / path.relative_to(SDK)
        if path.is_relative_to(".tenon/sdk"):
            path = Path("$sdk") / path.relative_to(".tenon/sdk")
        name = path.as_posix()
        row, col = int(row), int(col)
        try:
            # Compiler columns count UTF-8 bytes. Editor offsets count UTF-16 units.
            line = read(locate(folder, name, sdk=True)).split(b"\n")[row - 1]
            col = len(line[:max(0, col-1)].decode("utf8", "ignore").encode("utf-16-le")) // 2 + 1
        except (IndexError, OSError, ValueError):
            pass
        issues.append({"path": name, "line": row, "column": col, "severity": severity,
                       "message": message, "source": "Bid"})
    return issues[:256]


def check(project, data):
    root = project.root
    drafts = overlay(root, data.get("files", []))
    active = data.get("path", "main.bid")
    if locate(root, active).suffix != ".bid":
        active = "main.bid"
    with tempfile.TemporaryDirectory(prefix="tenon-ide-check-") as temp:
        folder = Path(temp)
        try:
            stage(root, folder, drafts)
        except ValueError as error:
            return {"ok": False, "issues": [{"path": "bid.mod", "line": 1, "column": 1,
                    "severity": "error", "message": str(error), "source": "Tenon"}]}
        issues, logs = [], []
        compiler = os.environ.get("BID") or "bid"
        for path in dict.fromkeys(("main.bid", active)):
            args = [compiler, "check", "--root", ".", "--no-cache", "--quiet"]
            if path != "main.bid":
                args.append("--lib")
            result = subprocess.run([*args, "./" + path], cwd=folder, stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=30)
            output = result.stdout.decode("utf-8", "replace")[-65536:]
            found = parsed(folder, output)
            if result.returncode and not found:
                found.append({"path": path, "line": 1, "column": 1, "severity": "error",
                              "message": output.strip()[:1000] or f"Bid · {result.returncode}", "source": "Bid"})
            issues.extend(issue for issue in found if issue not in issues)
            if output.strip():
                logs.append(output.strip())
            if result.returncode:
                break
    return {"issues": issues, "ok": not any(i["severity"] == "error" for i in issues), "log": "\n".join(logs)}


@functools.lru_cache(maxsize=1)
def sdk():
    result = {}
    for folder in ["engine", "native", "samples", "guides"]:
        suffix = ".md" if folder == "guides" else ".bid"
        for base, dirs, names in os.walk(SDK / folder):
            dirs[:] = [d for d in dirs if valid(d) and not (Path(base) / d).is_symlink()]
            for leaf in names:
                if not leaf.endswith(suffix):
                    continue
                name = "$sdk/" + (Path(base) / leaf).relative_to(SDK).as_posix()
                try:
                    result[name] = document(SDK, name)["text"]
                except (OSError, ValueError):
                    # A stale or unreadable file must not disable language tooling for every tab.
                    continue
    return dict(sorted(result.items()))


def sources(root):
    files, size = {}, 0
    for item in tree(root):
        if not item.get("editable") or item["size"] > 1 << 20 and item["kind"] != "script":
            continue
        size += item["size"]
        if size > 32 << 20:
            return {"files": files, "truncated": True}
        name = item["path"]
        try:
            files[name] = document(root, name)["text"]
        except (UnicodeError, ValueError):
            continue
    return {"files": files, "truncated": False}
