"""Preview unsaved rigid bodies with the exact solver used by games."""
from pathlib import Path
import tempfile

from workspace import engine
from .files import encode


def preview(project, data):
    body = encode(data.get("text"))
    if len(body) > 1 << 20:
        raise ValueError("物理资产最多 1 MiB")
    count = data.get("frames", 121)
    if type(count) is not int or not 1 <= count <= 181:
        raise ValueError("需采集 1 至 181 帧")
    mode = data.get("backend", "shared")
    if mode not in ("shared", "jolt"):
        raise ValueError("请选择跨平台或 Jolt 求解器")
    args = []
    if "body" in data or "impulse" in data:
        name = data.get("body")
        if not isinstance(name, str) or not name.strip() or len(name.encode()) > 128 or "\0" in name:
            raise ValueError("需要刚体名称")
        impulse = data.get("impulse")
        if (not isinstance(impulse, list) or len(impulse) != 3
                or not all(type(v) in (float, int) and -1e4 <= v <= 1e4 for v in impulse)):
            raise ValueError("冲量需要三个分量，每项的绝对值不超过 10000")
        args = ["--impulse", name, *map(str, impulse)]
    with tempfile.TemporaryDirectory(prefix="tenon-physics-") as folder:
        source = Path(folder) / "Mechanism.physics.json"
        source.write_bytes(body)
        return engine(project.app, "physics", source, "--backend", mode, "--frames", str(count),
                      "--json", *args)
