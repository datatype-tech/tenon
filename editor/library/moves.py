"""Plan, validate and publish a project-relative resource rename."""
from collections import Counter
from pathlib import Path

from . import move_text, reimport
from .graph import Graph
from .move_files import View, working
from .move_templates import Templates
from .recipes import MANIFEST


def graph(app, root):
    data = Graph(app, root, root / "assets").scan()
    errors = [i for i in data["issues"] if i["level"] == "error"]
    if errors:
        first = errors[0]
        raise ValueError(f'资源检查未通过 {first["file"]} · {first["detail"]}')
    return data["edges"]


def targets(data, after=lambda path: path):
    # Compare the whole dependency multiset, including script literals that
    # could become ambiguous or unexpectedly start matching a renamed asset.
    return Counter((str(after(Path(e["from"]))), str(after(Path(e["to"]))), e["field"],
                    e["entity"], e.get("target")) for e in data)


def move(app, root, source, destination, *, preview=False, literals=False, revision=None):
    if type(literals) is not bool or not all(isinstance(s, str) for s in (source, destination)):
        raise ValueError("移动请求无效。")
    with working(root) as folder:
        view = View(root, folder, source, destination)
        before = graph(app, root)
        refs = {Path(e["from"]) for e in before if Path(e["to"]) in view.lookup}
        if view.old.parts[0] == "assets":
            Templates(view, app).run()
        count = move_text.rewrite(view, refs, literals)
        if Path(MANIFEST) in view.start:
            reimport.prepare(view.work, app, log=lambda message: None)
        after = graph(app, view.work)
        wanted, got = targets(before, view.after), targets(after)
        missing = (wanted - got) or (got - wanted)
        if missing:
            src, dst, field, *_ = next(iter(missing))
            raise ValueError(f"移动会改变其他引用或产生歧义 {src} · {field} → {dst}")
        result = view.summary(count)
        result["scripts"] = sorted(str(path) for path in refs if path.suffix == ".bid")
        if not preview:
            if revision is not None and revision != result["revision"]:
                raise ValueError("项目自预览后已改变。请重新预览。")
            view.apply()
        return {**result, "preview": preview, "references": len(refs)}
