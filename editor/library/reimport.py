"""Stage a complete import before replacing any managed project assets."""
import json
import os
import subprocess
import tempfile
from pathlib import Path
from .document import local
from .recipes import LABELS, MANIFEST, RECEIPT, Plan, checksum, signature
from .store import exclusive


def audit(graph):
    spec = graph.root / MANIFEST
    if graph.root == graph.assets or not (spec.exists() or spec.is_symlink()):
        return
    graph.node(spec)
    try:
        plan = Plan(graph.root)
    except (ValueError, OSError, RecursionError) as error:
        graph.problem(spec, error)
        return
    for name, row in plan.rows.items():
        out = graph.root / name
        kind, state = row["tool"], row["status"]
        graph.link(spec, out, "recipe", name=kind)
        for value in row["inputs"]:
            graph.link(out, graph.root / value, "import", name=kind)
        graph.nodes[name]["import"] = {"tool":kind, "source":row["source"], "status":state,
                                       "label":LABELS[state], "options":row["args"]}
        if state != "ready":
            graph.problem(out, f"{kind} · {LABELS[state]}")


def build(app, source, target, row):
    target.parent.mkdir(parents=True, exist_ok=True)
    proc = subprocess.run([app, row["tool"], source, *row["args"], "-o", target],
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600)
    if proc.returncode or not target.is_file() or not target.stat().st_size:
        log = proc.stdout.decode("utf-8", "replace")[-1600:].strip()
        raise ValueError(f'{row["output"]} 导入失败\n{log}')
    return checksum(target)


def install(plan, work, names):
    # Check the manifest, every input and all prior outputs again just before
    # switching files. Hard-link old versions for rollback on a later I/O error.
    root = plan.root
    for name, expected in plan.hashes.items():
        if checksum(local(root, root, name)) != expected:
            raise ValueError(f"导入期间文件已变更，请重试 {name}")
    applied = []
    try:
        for n, name in enumerate(names):
            path = local(root, root, name)
            path.parent.mkdir(parents=True, exist_ok=True)
            backup = None
            if plan.hashes[name] is None:
                os.link(work / name, path)
            else:
                backup = work / f"{n}.old"
                os.link(path, backup)
                os.replace(work / name, path)
            applied.append((path, backup))
    except BaseException:
        for path, backup in reversed(applied):
            if backup is None:
                path.unlink()
            else:
                os.replace(backup, path)
        raise


def stage(plan, app, work, log):
    hashes = plan.hashes.copy()
    results, changed = {}, {}
    for name, row in plan.rows.items():
        key = signature(row, hashes)
        previous = plan.previous.get(name)
        if hashes[name] and previous and previous["fingerprint"] == key:
            results[name] = previous
            continue
        src = row["source"]
        log(f'Tenon {row["tool"]} | {src} → {name}')
        digest = build(app, (work if src in changed else plan.root) / src, work / name, row)
        if hashes[name] != digest:
            if hashes[name] and not previous:
                raise ValueError(f"拒绝覆盖没有生成记录的文件 {name}")
            changed[name] = digest
        results[name] = {"sha256":digest, "fingerprint":key}
        hashes[name] = digest
    names = list(changed)
    if results != plan.previous or not plan.hashes[RECEIPT]:
        data = {"schema":1, "outputs":results}
        (work / RECEIPT).write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, indent=2) + "\n",
                                    encoding="utf-8")
        names.append(RECEIPT)
    install(plan, work, names)
    return len(changed)


def prepare(root, app, check=False, log=print):
    if any(not (root / name).is_file() for name in ("bid.mod", "main.bid")):
        raise ValueError("需要包含 bid.mod 和 main.bid 的工程")
    with exclusive(root):
        plan = Plan(root)
        pending = 0
        for name, row in plan.rows.items():
            status = row["status"]
            if status in ("edited", "blocked"):
                raise ValueError(f"{LABELS[status]} · {name}，已保留原文件")
            if status != "ready":
                pending += 1
                if check:
                    log(f"{LABELS[status]} · {name}")
        if check and pending:
            raise ValueError("请先运行 tenon assets PROJECT --rebuild")
        count = 0
        if not check and (pending or set(plan.previous) != set(plan.rows)):
            with tempfile.TemporaryDirectory(prefix=".tenon-import-", dir=root) as folder:
                count = stage(plan, app, Path(folder), log)
        log(f"Tenon imports | {len(plan.rows)} rules | {count} updated")
