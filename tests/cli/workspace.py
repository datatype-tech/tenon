"""Exercise the local SDK workspace in the CLI, installed desktop mode and Chromium."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from ide_host import live, client
from common import EXE, ROOT


def check(root, node, chrome):
    os.environ.update(HOME=str(root), CHROME=chrome)
    folder = root / "Tenon Projects"
    with live("editor", "--desktop", "--no-open") as hub:
        model = hub("/projects")
        assert model["path"] == str(folder) and folder.is_dir() and model["items"] == []
        assert model["desktop"] and model["language"] == "zh" and len(model["templates"]) == 17
        assert hub("/heartbeat") == {"ok": True}
        pending, seen = {"hub.js"}, set()
        while pending:
            name = pending.pop()
            if name in seen:
                continue
            seen.add(name)
            source = hub("/" + name, raw=True).decode()
            if name != "vendor.js":
                pending.update(re.findall(r"""^import .*?from ['"]\./([a-z0-9-]+\.js)['"]""", source, re.M))
        assert "project-language.js" in seen
        hub("/core.js", status=404)
        for key in model["templates"]:
            assert hub("/preview/" + key, raw=True).startswith(b"\x89PNG")
        hub("/preview/bad", status=404)
        hub("/open", {"name": "My first game", "language": "fr"}, 400)
        for key, name in [("meridian", "Meridian"), ("voyage", "Voyage"), ("crossing", "Ember Crossing")]:
            subprocess.run([EXE, "init", folder / name, "--template", key], check=True, timeout=60)
        subprocess.run([node, ROOT / "tests/portable/workspace.mjs", hub.url], check=True, timeout=150)
        assert (folder / "New Project/main.bid").is_file()
        active = client(hub("/open", {"name": "New Project", "language": "en"})["url"])
        assert active("/heartbeat")["ok"]
        details = active("/editor/api/tree")
        assert details["desktop"] and details["hub"] == hub.url + "?lang=en"
    with live("editor", "--projects", folder, "--lang", "en") as hub:
        data = hub("/projects")
        assert not data["desktop"] and data["language"] == "en" and len(data["items"]) == 4
        hub("/heartbeat", status=404)
        hub("/create", {"name": "New Project", "template": "scene"}, 400)
        print("Desktop workspace, templates, SDK editor and CLI reopening OK")


def catalog(root):
    """Create and reopen every advertised template with the same SDK as the workspace."""
    folder = root / "目录和空格" / "Full catalog"
    folder.mkdir(parents=True)
    ids = {}
    with live("editor", "--projects", folder, "--lang", "zh") as hub:
        templates = hub("/projects")["templates"]
        assert len(templates) == len(set(templates)) == 17 and {"celadon", "counterform", "relay", "flux", "lantern"} <= set(templates)
        for i, key in enumerate(templates):
            name = f"Project {i + 1} {key}"
            request = {"name": name, "template": key, "language": "en" if i % 2 else "zh"}
            editor = client(hub("/create", request, timeout=120)["url"])
            tree = editor("/editor/api/tree")
            paths = {item["path"] for item in tree["items"]}
            assert "main.bid" in paths and "bid.mod" in paths, (key, paths)
            entry = editor("/editor/api/document?path=main.bid")
            assert entry["text"] == (folder / name / "main.bid").read_text()
            if key == "flux":
                assert {"assets/Flux.tnm", "assets/tenon.abilities.json", "wings.bid", "battle.bid"} <= paths
            if key == "relay":
                assert {"assets/Relay.tnw", "assets/Track.tnm", "course.bid", "race.bid"} <= paths
            if key == "counterform":
                assert {"assets/Marble.tvg", "assets/Counterform.tnm", "dials.bid"} <= paths
            ids[name] = tree["id"]
            subprocess.run([EXE, "check", folder / name], check=True, timeout=90)
        assert len(set(ids.values())) == len(templates)
    with live("editor", "--projects", folder, "--lang", "en") as reopened:
        assert len(reopened("/projects")["items"]) == len(ids)
        for name, project_id in ids.items():
            editor = client(reopened("/open", {"name": name})["url"])
            assert editor("/editor/api/tree")["id"] == project_id
        print(f"Created, type-checked and reopened {len(ids)} local SDK projects")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="Tenon-") as home:
        if sys.argv[2:] != ["--catalog"]:
            from workspace_import import check as check_import
            check(Path(home), *sys.argv[2:])
            check_import(Path(home), sys.argv[2])
        catalog(Path(home))
