"""Build saved scene grids and trace individual streaming regions through the local SDK."""
import base64
import json
from pathlib import Path
import tempfile

from .files import locate, stamp
from library.document import identifier
from library.grid_build import bake
from library.grid_bake import run
from library.worlds import parse


def picture(project, file, data):
    """Render the requested persisted region with its own camera and full asset loading."""
    if file.suffix != ".tnw" or not file.is_relative_to(project.root / "assets"):
        raise ValueError("请选择 assets 下的分区文件")
    name = data.get("region")
    if (not isinstance(name, str) or not name or name.startswith("--") or
            not any(row.get("name") == name for row in parse(file)["regions"])):
        raise ValueError("分区已改变，请重新打开")
    start = stamp(file)
    with tempfile.TemporaryDirectory(prefix="tenon-region-") as work:
        target, report = Path(work) / "image.png", Path(work) / "scene.json"
        run(project.app, "render", "--scene", file, "--region", name, "--backend", "cpu",
            "--headless", "--quality", "live", "--threads", "2", "--width", "640",
            "--height", "360", "--inspect", report, "-o", target)
        if stamp(file) != start:
            raise ValueError("渲染时分区有变化")
        info = json.loads(report.read_bytes())
        return dict(image=base64.b64encode(target.read_bytes()).decode("ascii"),
                    triangles=info["triangles"], entities=len(info["entities"]), materials=info["materials"])


def request(project, data):
    file = locate(project.root, data.get("path"))
    action = data.get("action")
    if action == "render":
        return picture(project, file, data)
    revision = data.get("revision")
    if action not in ("plan", "build") or (action == "build" and not revision):
        raise ValueError("生成前请先预览")
    target = file.with_name(identifier(data.get("name")) + ".tnw")
    return bake(project.app, project.root, file, target, data.get("options", {}),
                preview=action == "plan", revision=revision)
