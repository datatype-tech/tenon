"""Validate release metadata and select the files produced by tenon package."""
import hashlib
from pathlib import Path
import re
import shutil
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "portable"))
import chunks
import ngx_module


def run(*args, cwd=None, **kwargs):
    return subprocess.run(args, cwd=cwd, check=True, timeout=480, **kwargs)


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as f:
        for data in iter(lambda: f.read(1 << 20), b""):
            value.update(data)
    return value.hexdigest()


def text(value, limit=80):
    if not value or len(value.encode()) > limit or value != value.strip() or not value.isprintable() \
            or any(c in value for c in '$[]{}\\/:*?"<>|%'):
        raise ValueError("invalid product name or publisher")
    return value


def metadata(opts):
    if not re.fullmatch(r"[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*", opts.id) or not 2 <= len(opts.id) <= 60:
        raise ValueError("id must be 2 to 60 lowercase letters, digits, dots or dashes, starting with a letter")
    if not re.fullmatch(r"(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,4})", opts.version) \
            or any(int(x) > limit for x, limit in zip(opts.version.split("."), (255, 255, 65535))):
        raise ValueError("version must use MSI major.minor.build format (maximum 255.255.65535)")
    opts.name = text(opts.name or opts.id)
    opts.publisher = text(opts.publisher or opts.id)
    if not re.fullmatch(r"[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+", opts.email):
        raise ValueError("invalid maintainer email")
    opts.package = "tenon-" + opts.id
    opts.stem = f"{opts.package}-{opts.version}"
    if opts.release.is_symlink() or not opts.release.is_dir():
        raise ValueError("expected a local release directory")
    out = opts.output.resolve()
    if opts.output.is_symlink() or out.exists() or out.is_relative_to(opts.release.resolve()):
        raise ValueError("use a new output directory outside the release")
    return out


def paths(root, target, private):
    """No layout discovery from source projects or development build trees."""
    if root.is_symlink() or not root.is_dir():
        raise ValueError(f"missing {target} release directory")
    windows = target == "windows"
    main = "game.exe" if windows else ("bin/game" if (root / "bin/game").exists() else "game")
    if not (root / main).is_file() or not ((root / "licenses").is_dir() or
            (not windows and (root / "share/tenon/licenses").is_dir())):
        raise ValueError(f"expected a packaged {target} release with {main} and licenses")
    pages = root / "pages" if windows or main == "game" else root / "bin/pages"
    if pages.is_dir():
        index = list(chunks.files(pages.parent))
        if len(set(index)) != len(index) or set(index) != set(pages.glob("*.tpg")):
            raise ValueError("streaming page manifest does not match payload")
        for block in index:
            if digest(block) != block.stem:
                raise ValueError(f"damaged stream block {block.name}")
    seen = set()
    for src in sorted(root.rglob("*")):
        rel = src.relative_to(root)
        key = str(rel).casefold()
        if src.is_symlink() or not (src.is_dir() or src.is_file()):
            raise ValueError(f"expected a regular file or directory at {rel}")
        if src.is_dir():
            continue
        if any(name.startswith(".") or not name.isprintable() for name in rel.parts) or \
                src.suffix.lower() in (".key", ".p12", ".pfx", ".pem", ".bid", ".asc", ".kdbx") \
                or any(path and path.samefile(src) for path in private):
            raise ValueError(f"unexpected file in release at {rel}")
        if str(rel) == ("tenon_ngx.dll" if windows else "libtenon_ngx.so"):
            ngx_module.read(src, "windows" if windows else "linux")
        if windows:
            if not (str(rel) in ("game.exe", "tenon_ngx.dll") or
                    (rel.parts[0] == "licenses" and src.suffix == ".txt") or
                    str(rel) == "pages/index.txt" or
                    (rel.parts[0] == "pages" and re.fullmatch("[0-9a-f]{64}[.]tpg", src.name))):
                raise ValueError(f"unexpected Windows release file {rel}")
            for name in rel.parts:
                text(name, 120)
                if name.endswith(".") or re.fullmatch(r"(?i)(con|nul|prn|aux|com\d|lpt\d)(\..*)?", name):
                    raise ValueError(f"unsupported Windows path {rel}")
            if key in seen:
                raise ValueError(f"ambiguous Windows path {rel}")
            seen.add(key)
        elif rel.parts[0] not in ("bin", "lib", "licenses", "share", "assets", "game", "pages", "libtenon_ngx.so"):
            raise ValueError(f"unexpected Linux release file {rel}")
        yield src, rel


def stage(opts, folder, target):
    source = opts.release / target
    if opts.target != "all" and not source.exists():
        source = opts.release
    for src, rel in paths(source, target, (opts.pfx, opts.pass_file)):
        dest = folder / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)
        dest.chmod(0o755 if str(rel) in ("game", "bin/game", "bin/game-live") else 0o644)
