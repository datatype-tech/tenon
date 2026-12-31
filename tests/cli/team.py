"""Review both sides, then apply and undo using the public SDK executable."""
import json
import shutil
import subprocess
import sys

from common import EXE, ROOT, check

LEVEL = "assets/Ocean.tnm"
MAT = "assets/Blue.material.json"
BIN = "assets/blue.bin"


def command(action, root, *args, fail=False):
    proc = subprocess.run([EXE, "team", action, root, *args, "--json"],
                          text=True, capture_output=True, timeout=30)
    assert proc.returncode == int(fail), (action, proc.returncode, proc.stderr, proc.stdout[:500])
    assert "Traceback" not in proc.stderr
    return proc.stderr if fail else json.loads(proc.stdout)


def seed(root):
    (root / "assets").mkdir(parents=True)
    (root / "main.bid").write_text("var main() => 0;\n")
    (root / "bid.mod").write_text("module demo\n")
    (root / "notes.md").write_bytes(b"\xef\xbb\xbfHaze\r\nBoth\r\nWater\r\n")
    (root / "notes.md").chmod(0o640)
    (root / LEVEL).write_text('level Ocean {\n    # 冰\n    entity Cup { type=box; pos=0,1,0; size=1,1,1; }\n}\n')
    (root / MAT).write_text('{"nodes":[{"id":"edge","width":1,"mix":0.5}],"color":"red"}\n')
    (root / BIN).write_bytes(b"body\x00")
    (root / "old.txt").write_text("first")


def split(root):
    base, left, right = (root / name for name in ("Origin", "Left", "Right"))
    seed(base)
    for side in left, right:
        shutil.copytree(base, side)
    key = command("base", right, "--label", "春季")["id"]
    assert command("list", right)["base"][0]["count"] == 7
    assert not command("status", right, "--base", key)["files"]
    (right / "build").mkdir()
    (right / "build/no.txt").write_text("generated")
    (right / "notes.md").write_text("Haze\nBoth\nSteam\n")
    (left / "notes.md").write_bytes(b"\xef\xbb\xbfCloud\r\nBoth\r\nWater\r\n")
    for side, y, size, hue, fields in [
            (left, 2, 1, "blue", '"width":2,"mix":0.5'),
            (right, 3, 4, "gold", '"width":1,"mix":0.7')]:
        path = side / LEVEL
        path.write_text(path.read_text().replace("0,1,0", f"0,{y},0").replace("1,1,1", f"1,{size},1"))
        (side / MAT).write_text('{"nodes":[{"id":"edge",' + fields + '}],"color":"' + hue + '"}\n')
        (side / BIN).write_bytes(b"\x00" + hue.encode())
    (right / "old.txt").unlink()
    (right / "assets/new").mkdir()
    (right / "assets/new/sunset.bin").write_bytes(b"sunset")
    bundle = root / "Cloud.tnchange"
    assert command("export", right, "--base", key, "--label", "第一批", "-o", bundle)["count"] == 6
    other = root / "Other.tnchange"
    command("export", right, "--base", base, "--label", "第一批", "-o", other)
    assert bundle.read_bytes() == other.read_bytes()
    return left, bundle


def snapshot(root):
    return {p.relative_to(root): p.read_bytes() for p in root.rglob("*")
            if p.is_file() and ".tenon" not in p.parts}


def team(root):
    project, bundle = split(root)
    old = snapshot(project)
    path = root / "Plan.json"
    plan = command("review", project, bundle, "-o", path)
    assert plan["pending"] == 3 and plan["counts"] == {"conflict": 3, "add": 1, "delete": 1, "merge": 1}
    for name, expected in ((LEVEL, "Cup · pos"), (MAT, "/color"), (BIN, "整个文件")):
        detail = command("review", project, bundle, "--path", name)
        assert detail["version"] == plan["version"]
        assert detail["detail"]["parts"][0]["field"] == expected
    command("apply", project, bundle, "--plan", path, fail=True)
    assert snapshot(project) == old
    plan["choices"] = {LEVEL: {"0": "local"}, MAT: {"0": "incoming"}}
    path.write_text(json.dumps(plan))
    apply = ("apply", project, bundle, "--plan", path, "--keep", BIN)
    (project / "old.txt").write_text("raced")
    command(*apply, fail=True)
    (project / "old.txt").write_text("first")
    applied = command(*apply)
    assert len(applied["changed"]) == 5
    assert "# 冰" in (project / LEVEL).read_text()
    assert "pos=0,2,0; size=1,4,1;" in (project / LEVEL).read_text()
    assert json.loads((project / MAT).read_text()) == {
        "nodes": [{"id": "edge", "width": 2, "mix": 0.7}], "color": "gold"}
    assert (project / BIN).read_bytes() == b"\x00blue" and not (project / "old.txt").exists()
    assert (project / "notes.md").read_bytes() == b"\xef\xbb\xbfCloud\r\nBoth\r\nSteam\r\n"
    assert (project / "notes.md").stat().st_mode & 0o777 == 0o640
    result = snapshot(project)
    command(*apply, fail=True)
    undo = ("undo", project, applied["undo"])
    added = project / "assets/new/sunset.bin"
    added.write_bytes(b"changed")
    command(*undo, fail=True)
    added.write_bytes(b"sunset")
    assert snapshot(project) == result
    reverse = command(*undo)
    assert snapshot(project) == old
    command("undo", project, reverse["undo"])
    assert snapshot(project) == result


def guards(root):
    sys.path[:0] = [str(ROOT / "editor"), str(ROOT / "editor/publish")]
    from team_cases import run
    run(root, seed)


def editor(root):
    from ide_host import live
    project = root / "Harbor"
    seed(project)
    with live("editor", project) as request:
        def api(action, status=200, raw=False, **values):
            return request("/editor/api/team", {"action": action, **values}, status, raw=raw)
        key = api("base", label="起点")["id"]
        old = (project / LEVEL).read_text()
        (project / LEVEL).write_text(old.replace("0,1,0", "0,2,0"))
        state = api("status", id=key)
        assert state["files"][0]["path"] == LEVEL
        args = dict(id=key, label="杯子", files=[LEVEL], version=state["version"])
        archive = api("export", raw=True, **args)
        (project / LEVEL).write_text(old.replace("1,1,1", "1,3,1"))
        api("export", status=409, raw=False, **args)
        uploads = {"Content-Type": "application/octet-stream"}
        request("/editor/api/team-inbox", b"broken", 400, uploads)
        token = request("/editor/api/team-inbox", archive, 200, uploads)["id"]
        assert api("list")["inbox"][0]["id"] == token
        plan = api("review", id=token)
        assert plan["counts"] == {"merge": 1}
        details = api("review", id=token, version=plan["version"], path=LEVEL)
        assert "pos=0,2,0; size=1,3,1;" in details["detail"]["texts"]["result"]
        api("apply", status=409, id=token, version="a"*64)
        restored = api("apply", id=token, version=plan["version"])
        assert (project / LEVEL).read_text() == details["detail"]["texts"]["result"]
        api("undo", id=restored["undo"])
        assert (project / LEVEL).read_text() == old.replace("1,1,1", "1,3,1")
        api("forget", id=token, role="inbox")
        assert api("list")["inbox"] == []
        api("review", status=400, id=token)
        api("forget", status=400, id=key, role=[])
        api("forget", status=400, id="../../main.bid", role="base")


if __name__ == "__main__":
    from coedit_cases import collaboration
    check({"team": team, "team_guards": guards, "ide_team": editor, "ide_coedit": collaboration})
