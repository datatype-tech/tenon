"""Bind an editor release to exact local adapter files without accepting paths from the browser."""
from functools import cache
from hashlib import sha256
import importlib.util
import os
from pathlib import Path
import re


TARGETS = {"linux": ("desktop",), "linux-live": ("linux",), "windows": ("windows",),
           "all": ("linux", "windows")}
NOTICE = "TENON_LIVE_NGX_NOTICE"


@cache
def packaging():
    source = Path(__file__).resolve().parents[2] / "portable/ngx_module.py"
    spec = importlib.util.spec_from_file_location("tenon_adapter_package", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def describe(platform):
    """Report only the destination name and public build details. Never load the plugin."""
    module = packaging()
    notice = platform == "notice"
    variable, name = (NOTICE, "NGX.txt") if notice else module.MODULES[platform]
    item = {"variable": variable, "name": name, "state": "missing"}
    if not os.getenv(variable):
        return item
    try:
        data = module.notice_data() if notice else module.select(platform, True)
        item.update(state="ready", bytes=len(data), sha256=sha256(data).hexdigest())
    except (OSError, ValueError):
        item.update(state="invalid")
    return item


def inventory():
    return {key: describe(key) for key in (*packaging().MODULES, "notice")}


def environment(target, selected):
    """A release review may only select or disable files already configured by the SDK owner."""
    allowed = TARGETS.get(target, ())
    if not allowed or not isinstance(selected, dict) or set(selected) - {*allowed, "notice"}:
        raise ValueError("不支持的 DLSS 导出选项")
    env = {spec[0]: "" for spec in packaging().MODULES.values()}
    env[NOTICE] = ""
    if not selected:
        return env
    if not any(key in selected for key in allowed):
        raise ValueError("请先选择适配器")
    if bool(os.getenv(NOTICE)) != ("notice" in selected):
        raise ValueError("说明文件已改变，请重新检查导出设置")
    for key, expected in selected.items():
        if not isinstance(expected, str) or not re.fullmatch(r"[a-f0-9]{64}", expected):
            raise ValueError("无效的适配器校验值")
        item = describe(key)
        if item.get("sha256") != expected:
            raise ValueError("适配器或说明文件已更改，请刷新后重试")
        env[item["variable"]] = os.environ[item["variable"]]
    return env


def check_file(path, expected):
    if expected is None and not path.is_symlink() and not path.exists():
        return
    if (expected is None or path.is_symlink() or not path.is_file() or path.stat().st_size > 64 << 20 or
            sha256(path.read_bytes()).hexdigest() != expected):
        raise ValueError(f"成品中的 {path.name} 与检查结果不符")


def audit(staged, target, selected):
    """Check inclusion and exclusion before making the release visible in the project history."""
    for platform in TARGETS[target]:
        name = packaging().MODULES[platform][1]
        folder = staged / platform if target == "all" else staged
        app = folder / "bin" if platform == "desktop" or target == "all" and platform == "linux" else folder
        check_file(app / name, selected.get(platform))
        check_file(folder / "licenses/NGX.txt", selected.get("notice") if platform in selected else None)
