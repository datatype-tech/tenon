"""Bundle the static editor shell while keeping module URLs and live bindings intact."""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

from runtime import compile_source
import sample_pages

ENTRY = '<script type="module" src="app.js"></script>'
SHEET = re.compile(r'<link rel="stylesheet" href="([a-z0-9-]+\.css)">')
MODULE = re.compile(r"[a-z0-9-]+\.js")
DEFER = ("film-download", "film-media", "nav-panel", "shared", "team-window")


def metadata(tool, folder, root, *args):
    data = root / "modules.json"
    subprocess.run([tool, "--target=es2022", "--format=esm", "--log-level=warning",
                    "--outdir=" + str(root / "build"), "--metafile=" + str(data), *args],
                   cwd=folder, check=True, timeout=60)
    return json.loads(data.read_bytes())


def exports(tool, folder, options):
    """Resolve the startup graph and extract each ESM entry's named exports before bundling."""
    with TemporaryDirectory(prefix="tenon-web-shell-") as temp:
        startup = metadata(tool, folder, Path(temp), "app.js", *options)
        modules = sorted(startup["inputs"])
        if not all(MODULE.fullmatch(name) for name in modules):
            raise ValueError("Expected flat editor modules")
        plain = metadata(tool, folder, Path(temp), *modules)
    return {item["entryPoint"]: item["exports"] for item in plain["outputs"].values()}


def publish(folder, ext, data):
    if not data:
        raise ValueError("Empty editor shell")
    name = "shell-" + sha256(data).hexdigest() + "." + ext
    with (folder / name).open("xb") as stream:
        stream.write(data)
    return name


def javascript(tool, folder):
    """Re-export the same bindings at the original URLs. Never create a second editor state."""
    options = ["--bundle", *("--external:./" + name + ".js" for name in DEFER)]
    sources = exports(tool, folder, options)
    if "core.js" not in sources or "app.js" not in sources:
        raise ValueError("Incomplete editor entry points")
    entry = ['import "./app.js"']
    aliases = {}
    for index, name in enumerate(sorted(sources)):
        if name == "project-language.js":
            continue  # The stage and look workers also import this standalone module.
        fields = sources[name]
        if any(not re.fullmatch(r"[$_a-zA-Z][$_a-zA-Z0-9]*", field) for field in fields):
            raise ValueError("Unsupported ESM export in " + name)
        direct = [f"{field} as m{index}_{field}" for field in fields]
        reverse = [f"m{index}_{field} as {field}" for field in fields]
        if fields:
            entry.append("export {" + ",".join(direct) + '} from "./' + name + '"')
        aliases[name] = "export {" + ",".join(reverse) + '} from "./'
    code = subprocess.run([tool, "--format=esm", "--target=es2022", "--legal-comments=inline",
                           "--charset=utf8", "--minify", *options], input=("\n".join(entry) + "\n").encode(),
                          stdout=subprocess.PIPE, cwd=folder, check=True, timeout=60)
    bundle = publish(folder, "js", code.stdout)
    for name in ("archive-worker.js", "processor-worklet.js"):
        payload = compile_worker(tool, folder, name)
        (folder / name).write_bytes(payload)
    for name, prefix in aliases.items():
        (folder / name).write_text(prefix + bundle + '"\n', encoding="utf8")
    print(f"Editor startup: {len(sources)} modules -> {bundle}")
    return bundle


def compile_worker(tool, folder, name):
    """Workers and AudioWorklets have no page globals. Resolve their imports before replacing aliases."""
    result = subprocess.run([tool, name, "--bundle", "--format=esm", "--target=es2022",
                             "--minify", "--legal-comments=inline", "--charset=utf8"],
                            stdout=subprocess.PIPE, cwd=folder, check=True, timeout=60)
    if not result.stdout:
        raise ValueError("Empty editor worker " + name)
    return result.stdout


def compact(exe, folder):
    if not exe:
        return
    tool = Path(exe).resolve(strict=True)
    index = folder / "index.html"
    page = index.read_text(encoding="utf8")
    sheets = SHEET.findall(page)
    if page.count(ENTRY) != 1 or not sheets or len(set(sheets)) != len(sheets):
        raise ValueError("Unexpected editor markup")
    css = b"\n".join((folder / name).read_bytes() for name in sheets)
    style = publish(folder, "css", compile_source(tool, folder, "css", css))
    script = javascript(tool, folder)
    sample_pages.stage(folder)
    page = SHEET.sub(lambda m: m.group().replace(sheets[0], style) if m[1] == sheets[0] else "", page)
    index.write_text(page.replace(ENTRY, ENTRY.replace("app.js", script)), encoding="utf8")
