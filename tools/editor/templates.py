"""Use freshly initialized SDK projects for static template archives and immutable game code."""
from hashlib import sha256
from pathlib import Path
import re
import shutil
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

BUNDLED = {"meridian", "motion", "scene"}


def collect(cli, folder, site):
    """Keep the browser and native workspace catalogues in sync, including their cover artwork."""
    from ide.presets import TEMPLATES, PREVIEWS
    projects = {}
    for key in TEMPLATES:
        shutil.copyfile(PREVIEWS[key], site / f"cover-{key}.png")
        if key in BUNDLED:
            continue
        root = folder / key
        subprocess.run([cli, "init", root, "--template", key], check=True)
        with ZipFile(site / f"template-{key}.zip", "w") as archive:
            for path in sorted(root.rglob("*")):
                name = path.relative_to(root)
                if any(p.startswith(".") or p == "build" for p in name.parts):
                    continue
                if path.is_symlink():
                    raise ValueError(f"Unexpected symbolic link in {key}: {name}")
                if path.is_file():
                    info = ZipInfo(name.as_posix())
                    info.external_attr = 0o100644 << 16
                    archive.writestr(info, path.read_bytes(), ZIP_DEFLATED, compresslevel=3)
        projects[key] = root
    return projects


def fingerprints(projects):
    """Identify unmodified SDK scripts in ZIP or directory imports, independent of asset edits."""
    result = {}
    for key, project in projects.items():
        scripts = {}
        for path in sorted(project.rglob("*.bid")):
            name = path.relative_to(project)
            if any(p.startswith(".") or p == "build" for p in name.parts):
                continue
            normalized = path.read_bytes().replace(b"\r\n", b"\n")
            scripts[name.as_posix()] = sha256(normalized).hexdigest()
        if "main.bid" not in scripts or scripts in result.values():
            raise ValueError(f"Ambiguous template scripts for {key}")
        result[key] = scripts
    return result


def compile_templates(code, projects):
    """Namespace local modules so game types can coexist in a single fixed player.
    Only compile the SDK's original projects at packaging time. The network sample
    uses its bundled local partner for the offline preview.
    """
    for key, root in projects.items():
        if key == "coop":
            continue
        prefix = "workshop." + key + "."
        for path in sorted(root.rglob("*.bid")):
            name = path.relative_to(root)
            if any(p.startswith(".") or p == "build" for p in name.parts):
                continue
            text = path.read_text(encoding="utf-8")
            if name == Path("main.bid"):
                if text.count("var main()") != 1:
                    raise ValueError(f"Expected a single entry point in {key}")
                name = Path("entry.bid")
                text = text.replace("var main()", "var startTemplate()")

            def local(match):
                module = match[1]
                if module.split(".")[0] in ("std", "tenon"):
                    return match[0]
                return 'import("' + prefix + module + '")'

            target = code / "workshop" / key / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(re.sub(r'\bimport\("([\w.]+)"\)', local, text), encoding="utf-8")
