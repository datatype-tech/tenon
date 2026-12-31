"""Normalize tracked transforms, solver motion and visibility for region activation."""
import re

from .document import identifier


def validate(rows, *, grid=False):
    """Keep a composed layer name intact. Grids only refer to the original scene's entities."""
    if not isinstance(rows, list) or len(rows) > 512:
        raise ValueError("Expected up to 512 carry records")
    seen, records = set(), []
    for row in rows:
        if not isinstance(row, dict) or set(row) - {"name", "pose", "enabled", "motion"}:
            raise ValueError("Expected a carry record with name, pose, enabled and optional motion")
        name = row.get("name")
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]{0,193}", name):
            raise ValueError("Invalid carry name")
        if grid:
            identifier(name)
        pose, enabled = row.get("pose", "local"), row.get("enabled", True)
        motion = row.get("motion", False)
        if not isinstance(motion, bool) or (motion and pose != "world"):
            raise ValueError("Carrying a rigid body requires a world pose for " + name)
        if name in seen or name == "Game":
            raise ValueError("Duplicate or reserved carry name " + name)
        if (pose not in ("local", "world", "none") or not isinstance(enabled, bool)
                or (pose == "none" and not enabled)):
            raise ValueError("Invalid carry channels for " + name)
        seen.add(name)
        records.append(dict(name=name, pose=pose, enabled=enabled))
        if motion:
            records[-1]["motion"] = True
    return records


def channels(name, value):
    """Convert one repeatable --carry option into the manifest's independent channels."""
    if value in ("motion", "motion-only"):
        return dict(name=name, pose="world", enabled=value == "motion", motion=True)
    if value not in ("world", "local", "world-only", "local-only", "enabled"):
        raise ValueError("Expected world, local, motion, world-only, local-only, motion-only or enabled")
    return dict(name=name, pose="none" if value == "enabled" else value.split("-")[0],
                enabled=not value.endswith("-only"))
