"""Resolve nested prefab references independently of file traversal order."""
from .assembly import depth, parts
from .document import MARK, local
from .store import checked_item, digest


def related(heads, draft):
    """Only follow reachable component heads when editing a standalone file."""
    files = {p.stem: p for p in heads}
    todo = {tag[1] for tag in MARK.finditer(draft.decode())}
    visited = set()
    while todo:
        key = todo.pop()
        if key in visited or key not in files:
            continue
        visited.add(key)
        yield files[key]
        try:
            todo.update(k for k, _ in parts(checked_item(files[key])[0]))
        except (OSError, ValueError, RecursionError):
            pass  # Graph.index reports this invalid head.


def audit(graph):
    versions = {graph.key(path): version for path, version in graph.heads.items()}
    links, known, history = {}, {}, {}
    for edge in graph.edges:
        if edge["field"] != "prefab":
            continue
        src, dest, pin = edge["from"], edge["to"], edge["version"]
        if src in versions:
            links.setdefault(src, set()).add(dest)
        if dest not in versions or versions[dest] == pin:
            continue
        source, item = graph.root / src, (graph.root / dest).stem
        graph.problem(source, f'{edge["entity"]} 有新版本 {item}', edge["line"], "warning")
        if pin not in history:
            try:
                path = local(graph.root, graph.root, f"prefabs/.history/{pin}.tnpf")
                history[pin] = digest(checked_item(path)[1]) == pin
            except (ValueError, OSError, RecursionError):
                history[pin] = False
        if not history[pin]:
            graph.problem(source, f"{item} 缺少可校验的合并基准 {pin[:12]}", edge["line"])
    for src in sorted(links):
        try:
            depth(src, lambda key: sorted(links.get(key, ())), known)
        except ValueError as error:
            graph.problem(graph.root / src, error)
