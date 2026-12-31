"""Path consistency, malformed packages, interrupted commits and conflict boundaries."""
from unittest.mock import patch
import zipfile

from team import decide, exchange, lines, markup, objects, packet, review, storage, transaction
from common import EXE


def reject(fn, *args):
    try:
        fn(*args)
    except (OSError, ValueError):
        return
    raise AssertionError((fn, args))


def rollback(root):
    first = (root / "notes.md").read_bytes()
    changes = {
        "notes.md": (first, b"updated"),
        "Folder/thing.txt": (None, b"new"),
        "old.txt": (b"first", None),
        "Last.txt": (None, b"fault"),
    }
    original = transaction.replace

    def fault(*args):
        if args[1] == "Last.txt":
            raise OSError("simulated write failure")
        return original(*args)

    with patch.object(transaction, "replace", fault):
        reject(transaction.commit, root, "中断", changes)
    assert (root / "notes.md").read_bytes() == first and not (root / "Folder").exists()
    assert (root / "old.txt").read_bytes() == b"first" and not exchange.records(root)["undo"]
    key, _ = transaction.backup(root, "进程退出", changes)
    original(root, "notes.md", first, b"updated", [])
    assert transaction.undo(EXE, root, key)["changed"] == ["notes.md"]
    assert (root / "notes.md").read_bytes() == first


def formats(root):
    level = (root / "assets/Ocean.tnm").read_text()
    choice = decide.Choice("auto")
    result = markup.merge(EXE, "Ocean.tnm", level, level.replace("pos=", "roughness=0.4; pos="),
                          level.replace("size=", "color=1,0,0; size="), choice.choose)
    assert not choice.conflicts and "color=1,0,0;" in result and "roughness=0.4;" in result
    result = objects.merge('{"x":null}', '{}', '{"x":false}', choice.choose)
    assert result == "{}" and choice.conflicts[-1]["field"] == "/x"
    assert objects.merge('{"a":1}', '{"a":true}', '{"a":2}', choice.choose) == '{"a":true}'
    reject(objects.parse, '{"duplicate":1,"duplicate":2}')
    reject(objects.parse, "[NaN]")
    assert lines.merge("a\nb\nc", "a\nb\nc\n", "d\nb\nc", choice.choose) == "d\nb\nc\n"
    assert lines.merge("", "x", "y", choice.choose) == "x"
    assert len(choice.conflicts) == 3
    assert decide.Choice({"0": "incoming"}).choose("x", "1", "2", "3") == "3"
    for invalid in ("parts", ["local"], {"1": "other"}):
        reject(decide.Choice, invalid)


def invalid(root, folder):
    bundle = packet.Bundle("change", "检查")
    key = bundle.include(b"data")
    for invalid_name in ("/out.txt", "empty//a.txt", "a\\x.txt", "../x.txt", "$sdk/a.md",
                         ".tenon/editor/x.txt", "build/x.bin", "NUL.txt", "assets/CON/a.bin"):
        bundle.rows = {invalid_name: (None, key)}
        reject(bundle.check)
    for names in [("a.txt", "A.txt"), ("a.txt", "a.txt/b.txt"), ("Art/A.bin", "art/B.bin")]:
        reject(storage.unique, names)
    bundle.rows = {"old.txt": (None, key)}
    other = folder / "broken.tnchange"
    with zipfile.ZipFile(other, "w") as archive:
        archive.writestr(packet.INDEX, packet.encode(bundle.index()))
        archive.writestr(key, b"edited")
    reject(packet.read, other)
    target = root / "outside"
    target.symlink_to(folder)
    bundle.rows = {"outside/result.txt": (None, key)}
    reject(review.inspect, EXE, root, bundle)
    assert not (folder / "result.txt").exists()
    with storage.exclusive(root):
        reject(transaction.apply, EXE, root, bundle, "a" * 64)


def run(folder, seed):
    project = folder / "Demo"
    seed(project)
    rollback(project)
    formats(project)
    invalid(project, folder)
