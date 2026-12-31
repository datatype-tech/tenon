"""Tie offscreen comparisons to one camera-adjusted scene draft and one local asset revision."""
from hashlib import sha256
import json
from pathlib import Path
import re
import stat


def snapshot(root, data, source):
    """Check names and file metadata without streaming gigabytes of textures into Python."""
    if "series" not in data:
        return None
    series = data["series"]
    if (not isinstance(series, str) or not re.fullmatch(r"new|[0-9a-f]{64}", series)
            or data["action"] != "render" or data.get("window") or data.get("review") or "referenceScale" in data):
        raise ValueError("多档对比只接受同一关卡的离屏渲染")
    draft = sha256(source).hexdigest()
    setup = [draft, data["path"], data.get("width", 1280), data.get("quality", "live"),
             data.get("frames", 3), data.get("orbit", False)]
    digest = sha256(json.dumps(setup, separators=(",", ":")).encode("utf-8"))
    folder = Path(root) / "assets"
    pending = [folder]
    while pending:
        path = pending.pop()
        info = path.lstat()
        if stat.S_ISDIR(info.st_mode):
            pending.extend(sorted(path.iterdir(), reverse=True))
        elif stat.S_ISREG(info.st_mode):
            key = [path.relative_to(folder).as_posix(), info.st_size, info.st_mtime_ns, info.st_ctime_ns,
                   info.st_dev, info.st_ino]
            digest.update(json.dumps(key, separators=(",", ":")).encode("utf-8"))
        else:
            raise ValueError("多档对比的资源目录只接受普通文件和目录")
    return dict(id=digest.hexdigest(), draft=draft)
