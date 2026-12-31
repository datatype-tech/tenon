"""Build a verified differential release from two of this project's immutable exports."""
from hashlib import sha256
import json
from pathlib import PurePosixPath
import re
import stat
import tarfile
import zipfile

SUFFIX = {"web": "-web.zip", "windows": "-windows-x86_64.zip", "linux": "-linux-x86_64.tar.gz",
          "linux-live": "-linux-live-x86_64.tar.gz", "linux-arm64": "-linux-arm64.tar.gz"}
GROUP = ("web", "windows", "linux")
LIMIT = 32 << 30


def options(data):
    if set(data) != {"target", "base", "revision", "platform"} or data["platform"] not in (*SUFFIX, "all"):
        raise ValueError("请选择补丁对应的客户端平台")
    for key in ("base", "revision"):
        if not isinstance(data[key], str) or not re.fullmatch(r"\d{8}-\d{6}-[a-f0-9]{8}", data[key]):
            raise ValueError("构建编号无效")
    if data["base"] == data["revision"]:
        raise ValueError("请选择两次不同的构建")
    return GROUP if data["platform"] == "all" else (data["platform"],)


def copy_entry(folder, prefix, name, length, execute, stream, budget, check):
    """Restore only regular entries in the layout produced by archives.compress."""
    path = PurePosixPath(name)
    if (not path.parts or path.is_absolute() or path.as_posix() != name or "\\" in name or ":" in name
            or any(p.startswith(".") or not p.isprintable() for p in path.parts)
            or len(path.parts) > 97 or (prefix and path.parts[0] != prefix)):
        raise ValueError("发布包内部文件名无效")
    relative = path.parts[1:] if prefix else path.parts
    if not relative or not 0 <= length <= budget:
        raise ValueError("发布包大小或目录结构无效")
    dest = folder.joinpath(*relative)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("xb") as target:
        left = length
        while left:
            check()
            chunk = stream.read(min(1 << 20, left))
            if not chunk:
                raise ValueError("发布包文件不完整")
            target.write(chunk)
            left -= len(chunk)
        if stream.read(1):
            raise ValueError("发布包文件长度不符")
    dest.chmod(0o755 if execute else 0o644)
    return budget - length


def unpack(source, folder, prefix, zipped, budget, check):
    if zipped:
        with zipfile.ZipFile(source) as archive:
            for item in archive.infolist():
                check()
                mode = item.external_attr >> 16
                if not stat.S_ISREG(mode):
                    raise ValueError("ZIP 包包含非常规文件")
                with archive.open(item) as stream:
                    budget = copy_entry(folder, prefix, item.filename, item.file_size,
                                        mode & 0o111, stream, budget, check)
    else:
        with tarfile.open(fileobj=source, mode="r|gz") as archive:
            for item in archive:
                check()
                if not item.isfile():
                    raise ValueError("TAR 包包含非常规文件")
                with archive.extractfile(item) as stream:
                    budget = copy_entry(folder, prefix, item.name, item.size, item.mode & 0o111,
                                        stream, budget, check)
    return budget


def restore(jobs, key, platforms, root):
    row = next((r for r in jobs.releases[:20] if r["id"] == key), None)
    if row is None:
        raise ValueError("历史构建已不可用，请刷新后重试")
    budget = LIMIT
    for platform in platforms:
        if row["target"] != platform and not (row["target"] == "all" and platform in GROUP):
            raise ValueError("构建与所选平台不匹配")
        suffix = SUFFIX[platform]
        matches = [item for item in row["files"] if item["name"].endswith(suffix)]
        if len(matches) != 1:
            raise ValueError("没有唯一的客户端发布包")
        item, = matches
        path = jobs.folder / key / item["name"]
        if path.resolve() != path or not path.is_file() or path.stat().st_size != item["bytes"]:
            raise ValueError("历史构建已改变")
        with path.open("rb") as source:
            digest = sha256()
            for part in iter(lambda: source.read(1 << 20), b""):
                jobs.check()
                digest.update(part)
            if digest.hexdigest() != item["sha256"]:
                raise ValueError("历史构建校验失败")
            source.seek(0)
            folder = root / platform if len(platforms) > 1 else root
            prefix = "" if platform == "web" else path.name[:-len(suffix)]
            budget = unpack(source, folder, prefix, suffix.endswith(".zip"), budget, jobs.check)


def build(jobs, data, platforms, temp, out):
    jobs.stage("unpack")
    base, revision = temp / "base", temp / "revision"
    restore(jobs, data["base"], platforms, base)
    restore(jobs, data["revision"], platforms, revision)
    jobs.stage("delta")
    patch = out / (jobs.name + "-" + data["platform"] + ".tnp")
    result = jobs.run(jobs.engine, "patch", "create", base, revision, "-o", patch, "--json", reply=True)
    if result["base"] == result["target"]:
        raise ValueError("所选版本的客户端内容相同")
    jobs.stage("verify")
    verified = jobs.run(jobs.engine, "patch", "verify", base, patch, "--sha256", result["sha256"],
                        "--json", reply=True)
    if verified != dict(result, verified=True):
        raise ValueError("补丁重建结果与目标构建不匹配")
    metadata = dict(verified, settings=data, patch=patch.name)
    (out / "update.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf8")
    return verified
