"""Build a Windows x64 MSI with a persistent upgrade family and per-file components."""
from pathlib import Path
import subprocess
import uuid
import xml.etree.ElementTree as ET

from layout import digest, run, stage
from signing import authenticode


def stable(name):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "tenon/windows/x64/" + name)).upper()


def markup(opts, files):
    wxs = ET.Element("Wix", xmlns="http://schemas.microsoft.com/wix/2006/wi")
    add = ET.SubElement
    product = add(wxs, "Product", Id=stable(opts.id + "/v/" + opts.version),
                  Name=opts.name, Version=opts.version, Manufacturer=opts.publisher,
                  Language="1033", Codepage="65001", UpgradeCode=stable(opts.id))
    add(product, "Package", InstallerVersion="500", Compressed="yes", InstallScope="perMachine")
    add(product, "Media", Id="1", Cabinet="Data.cab", EmbedCab="yes")
    add(product, "MajorUpgrade", DowngradeErrorMessage="A newer version of this game is installed.")
    root = add(product, "Directory", Id="TARGETDIR", Name="SourceDir")
    programs = add(root, "Directory", Id="ProgramFiles64Folder")
    add(root, "Directory", Id="ProgramMenuFolder")
    install = add(programs, "Directory", Id="GAMEFOLDER", Name=opts.package)
    feature = add(product, "Feature", Id="Game", Title=opts.name, Level="1")
    dirs = {Path("."): install}
    for i, file in enumerate(files):
        rel = file.relative_to("payload")
        for folder in reversed(rel.parents):
            if folder not in dirs:
                dirs[folder] = add(dirs[folder.parent], "Directory", Id=f"D{len(dirs)}", Name=folder.name)
        component = add(dirs[rel.parent], "Component", Id=f"C{i}", Win64="yes",
                        Guid=stable(opts.id + "/file/" + str(rel).casefold()))
        entry = add(component, "File", Id=f"F{i}", Name=rel.name, Source=file.as_posix(), KeyPath="yes")
        if str(rel) == "game.exe":
            add(entry, "Shortcut", Id="StartGame", Name=opts.name, Advertise="yes",
                Directory="ProgramMenuFolder", WorkingDirectory="GAMEFOLDER",
                Arguments=f'--save-dir "[LocalAppDataFolder]Tenon\\{opts.id}"')
        add(feature, "ComponentRef", Id=f"C{i}")
    return ET.ElementTree(wxs)


def export(path, table):
    content = run("msiinfo", "export", path, table, stdout=subprocess.PIPE).stdout.decode()
    return [line.split("\t") for line in content.splitlines()]


def labels(opts, work, path):
    # wixl 0.103 can write Unicode to SummaryInformation while leaving its
    # string pool at codepage 0. Restore the fields before signing the MSI.
    names = {"Property": {"ProductName": (1, opts.name), "Manufacturer": (1, opts.publisher)},
             "Shortcut": {"StartGame": (2, opts.name)}, "Feature": {"Game": (2, opts.name)}}
    if not (opts.name + opts.publisher).isascii():
        force = work / "_ForceCodepage.idt"
        force.write_bytes(b"\r\n\r\n65001\t_ForceCodepage\r\n")
        run("msibuild", path, "-i", force)
        for table, mapped in names.items():
            rows = export(path, table)
            for row in rows[3:]:
                if row[0] in mapped:
                    column, value = mapped[row[0]]
                    row[column] = value
            source = work / (table + ".idt")
            data = "".join("\t".join(row) + "\r\n" for row in rows)
            source.write_bytes(data.encode())
            run("msibuild", path, "-i", source)
    for table, mapped in names.items():
        rows = {row[0]: row for row in export(path, table)[3:]}
        for key, (pos, value) in mapped.items():
            if key not in rows or rows[key][pos] != value:
                raise ValueError(f"MSI lost the {key} label")


def build(opts, work, dest):
    payload = work / "payload"
    stage(opts, payload, "windows")
    binary = payload / "game.exe"
    with binary.open("rb") as f:
        if f.read(2) != b"MZ":
            raise ValueError("expected Windows PE game.exe")
        f.seek(60)
        f.seek(int.from_bytes(f.read(4), "little"))
        if f.read(6) != b"PE\0\0\x64\x86":
            raise ValueError("expected x64 game.exe")
    authenticode(opts, binary)
    path = dest / (opts.stem + "-x64.msi")
    files = sorted(p.relative_to(work) for p in payload.rglob("*") if p.is_file())
    markup(opts, files).write(work / "game.wxs", encoding="utf-8", xml_declaration=True)
    run("wixl", "-a", "x64", "-o", path, "game.wxs", cwd=work)
    labels(opts, work, path)
    authenticode(opts, path)
    tables = run("msiinfo", "tables", path, stdout=subprocess.PIPE, text=True).stdout.splitlines()
    if not {"Shortcut", "Upgrade", "File", "Component"}.issubset(tables):
        raise ValueError("missing MSI installation or upgrade data")
    verify = work / "unpack"
    verify.mkdir()
    run("msiextract", "-C", verify, path, stdout=subprocess.DEVNULL)
    extracted = list(verify.rglob("game.exe"))
    if len(extracted) != 1:
        raise ValueError("expected a single installed game.exe")
    folder = extracted[0].parent
    for file in files:
        if digest(work / file) != digest(folder / file.relative_to("payload")):
            raise ValueError(f"MSI round trip failed for {file}")
    return path
