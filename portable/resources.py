"""Resolve the optional SDK asset list shared by desktop and portable builds."""
import json
from pathlib import Path
import re
import shutil
import sys


def hud_fonts(project):
    """A text HUD uses default faces unless the author chose project fonts."""
    path = project / "assets/tenon.hud.json"
    if not path.exists():
        return []
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 131072:
        raise ValueError(f"Invalid HUD at {path}")
    try:
        doc = json.loads(path.read_text(encoding="utf-8-sig"))
        if not isinstance(doc, dict) or not isinstance(doc.get("widgets"), list):
            raise ValueError("expected widgets")
    except (ValueError, RecursionError) as error:
        raise ValueError(f"{path}: invalid HUD document") from error
    if not any(isinstance(w, dict) and w.get("type") in ("text", "button") for w in doc["widgets"]):
        return []
    families = [("latin", "DejaVuSans-Bold.ttf"), ("han", "DroidSansFallbackFull.ttf")]
    return ["game/fonts/" + font for key, font in families if not doc.get(key)]


def requested(sdk, project):
    """None keeps automatic packing, an empty list means no shared assets."""
    manifest = project / "tenon.assets"
    if manifest.is_symlink():
        raise ValueError(f"Expected a regular file at {manifest}")
    if not manifest.exists():
        return None
    if not manifest.is_file() or manifest.stat().st_size > 1024 * 1024:
        raise ValueError(f"Invalid asset list at {manifest}")
    result = {}
    for n, line in enumerate(manifest.read_text(encoding="utf-8-sig").splitlines(), 1):
        name = line.strip()
        if not name or name.startswith("#"):
            continue
        if not re.fullmatch(r"(?:[A-Za-z0-9_-]+/)+[A-Za-z0-9_-]+\.(?:ttf|wav|ogg|glb|tnm|json|tnam|tnav|tnfx)", name):
            raise ValueError(f"{manifest}:{n}: invalid SDK asset {name!r}")
        path = sdk / "samples" / name
        if path.is_symlink() or not path.is_file() or path.resolve() != path.absolute():
            raise ValueError(f"{manifest}:{n}: missing or linked SDK asset {name!r}")
        if name in result:
            raise ValueError(f"{manifest}:{n}: duplicate SDK asset {name!r}")
        result[name] = path
    for name in hud_fonts(project):
        path = sdk / "samples" / name
        if not path.is_file() or path.resolve() != path.absolute():
            raise ValueError(f"Missing or linked HUD font {name}")
        result.setdefault(name, path)
    return list(result.values())


def stage(sdk, project, dest=None):
    items = requested(sdk, project)
    if dest is None or items is None:
        return
    if any(item.suffix == ".ttf" for item in items):
        fonts = sdk / "samples/game/fonts"
        items.extend([fonts / "Apache-2.0", *sorted(fonts.glob("*-LICENSE"))])
    for path in items:
        target = dest / path.relative_to(sdk)
        target.parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(path, target)


if __name__ == "__main__":
    try:
        stage(Path(__file__).resolve().parents[1], *map(Path, sys.argv[1:]))
    except (OSError, ValueError) as error:
        sys.exit(f"Tenon: {error}")
