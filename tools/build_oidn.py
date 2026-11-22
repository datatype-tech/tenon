#!/usr/bin/env python3
"""Bootstrap pinned, CPU-only static OIDN without changing system packages.

Run from any directory: python3 /path/to/tenon/tools/build_oidn.py
Requires Linux x86_64, Python 3.12+, CMake, Make, a C/C++ compiler and TBB
development files (Ubuntu: libtbb-dev). Downloads stay in build-deps/oidn.
The installed OIDN archives still depend on the system's shared TBB runtime.
"""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import re
import shlex
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.request


ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "build-deps" / "oidn"
BUILD = WORK / "build"
PREFIX = ROOT / "third_party" / "install" / "linux-x86_64" / "oidn"
SOURCE = ROOT / "third_party" / "oidn"
ISPC = ROOT / "third_party" / "ispc"
OIDN_VERSION = "2.5.1"
ISPC_VERSION = "1.30.0"
ARCHIVES = {
    "oidn": {
        "version": OIDN_VERSION,
        "url": "https://github.com/RenderKit/oidn/releases/download/v2.5.1/oidn-2.5.1.src.tar.gz",
        "sha256": "e71fd043a70f1cc80e301d1b90df6c1f536098c4dd94baa612742f6db3369c36",
        "size": 89070539,
        "root": "oidn-2.5.1",
    },
    "ispc": {
        "version": ISPC_VERSION,
        "url": "https://github.com/ispc/ispc/releases/download/v1.30.0/ispc-v1.30.0-linux.tar.gz",
        "sha256": "63e7d61037849fa1ed644f0398d21740ee9f880b9bf81f017c65eebe1d42c02b",
        "size": 109346446,
        "root": "ispc-v1.30.0-linux",
    },
}
CHUNK_SIZE = 4 * 1024 * 1024


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def save_json(path, value):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n")
    temporary.replace(path)


def load_json(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def download(spec):
    """Verified cache, with bounded range requests and resumable partial files."""
    directory = WORK / "downloads"
    directory.mkdir(parents=True, exist_ok=True)
    archive = directory / spec["url"].rsplit("/", 1)[1]
    if archive.exists():
        if archive.stat().st_size == spec["size"] and sha256(archive) == spec["sha256"]:
            print(f"Verified cached archive: {archive.name}", flush=True)
            return archive
        raise RuntimeError(f"Cached archive failed SHA-256 validation: {archive}")

    partial = archive.with_suffix(archive.suffix + ".part")
    if partial.exists() and partial.stat().st_size > spec["size"]:
        raise RuntimeError(f"Oversized partial download: {partial}")
    curl = shutil.which("curl")
    if curl:
        # curl's HTTP/2 transport is considerably faster on some GitHub routes.
        # Keep the standard-library path below for hosts without curl.
        for attempt in range(20):
            if partial.exists() and partial.stat().st_size == spec["size"]:
                break
            print(f"Downloading {archive.name} with curl (resumable, attempt {attempt + 1}/20)", flush=True)
            with (WORK / "download.log").open("a") as log:
                result = subprocess.run([
                    curl, "--location", "--fail", "--continue-at", "-",
                    "--connect-timeout", "20", "--max-time", "45",
                    "--speed-time", "45", "--speed-limit", "1024",
                    "--silent", "--show-error", "--max-filesize", str(spec["size"]),
                    "--header", "Accept-Encoding: identity",
                    "--user-agent", "Tenon-OIDN-bootstrap/1",
                    "--output", str(partial), spec["url"],
                ], stdout=log, stderr=subprocess.STDOUT)
            if result.returncode == 0:
                break
            if attempt == 19:
                raise RuntimeError(f"curl download failed; see {WORK / 'download.log'}; rerun to resume")
            if partial.exists():
                print(f"Retained {partial.stat().st_size}/{spec['size']} bytes; reconnecting", flush=True)
            time.sleep(2)
        if partial.stat().st_size != spec["size"] or sha256(partial) != spec["sha256"]:
            raise RuntimeError(f"Downloaded archive failed size/SHA-256 validation: {partial}")
        partial.replace(archive)
        return archive

    failures = 0
    while not partial.exists() or partial.stat().st_size < spec["size"]:
        start = partial.stat().st_size if partial.exists() else 0
        end = min(start + CHUNK_SIZE, spec["size"]) - 1
        request = urllib.request.Request(
            spec["url"],
            headers={
                "Range": f"bytes={start}-{end}",
                "Accept-Encoding": "identity",
                "User-Agent": "Tenon-OIDN-bootstrap/1",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                if response.status == 206:
                    expected = f"bytes {start}-{end}/{spec['size']}"
                    if response.headers.get("Content-Range") != expected:
                        raise RuntimeError("Unexpected HTTP Content-Range for " + spec["url"])
                    expected_bytes = end - start + 1
                    mode = "ab"
                elif response.status == 200 and start == 0:
                    expected_bytes = spec["size"]
                    mode = "wb"
                else:
                    raise RuntimeError("Server did not honor a resumed download")
                received = 0
                with partial.open(mode) as output:
                    while received < expected_bytes:
                        data = response.read(min(256 * 1024, expected_bytes - received))
                        if not data:
                            raise OSError("Download ended before the expected byte count")
                        output.write(data)
                        received += len(data)
            failures = 0
            print(
                f"Downloading {archive.name}: "
                f"{partial.stat().st_size}/{spec['size']} bytes",
                flush=True,
            )
        except (OSError, urllib.error.URLError) as error:
            failures += 1
            if failures >= 5:
                raise RuntimeError(f"Download failed; rerun to resume {partial}: {error}") from error
            print(f"Download retry {failures}/4: {error}", flush=True)
            time.sleep(min(failures * 2, 8))

    if sha256(partial) != spec["sha256"]:
        raise RuntimeError(f"Downloaded archive failed SHA-256 validation: {partial}")
    partial.replace(archive)
    return archive


def unpack(name, destination):
    spec = ARCHIVES[name]
    receipt = destination / ".tenon-bootstrap.json"
    if destination.exists():
        if load_json(receipt) == spec:
            print(f"Reusing {name} {spec['version']}: {destination}", flush=True)
            return
        raise RuntimeError(f"Refusing to overwrite an unrecognized source/SDK directory: {destination}")

    archive = download(spec)
    staging = WORK / ("unpack-" + name)
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir()
    print(f"Extracting complete {name} archive...", flush=True)
    with tarfile.open(archive, "r:gz") as bundle:
        members = bundle.getmembers()
        for member in members:
            path = PurePosixPath(member.name)
            if path.is_absolute() or ".." in path.parts or not path.parts or path.parts[0] != spec["root"]:
                raise RuntimeError(f"Unexpected archive member: {member.name}")
        bundle.extractall(staging, members=members, filter="data")
    extracted = staging / spec["root"]
    save_json(extracted / ".tenon-bootstrap.json", spec)
    destination.parent.mkdir(parents=True, exist_ok=True)
    extracted.rename(destination)
    staging.rmdir()


def run(command, log):
    print("Running: " + shlex.join(str(part) for part in command), flush=True)
    environment = os.environ.copy()
    environment["CMAKE_BUILD_PARALLEL_LEVEL"] = "1"
    environment["MAKEFLAGS"] = "-j1"
    environment["OMP_NUM_THREADS"] = "1"
    with log.open("a", buffering=1) as output:
        output.write("\n$ " + shlex.join(str(part) for part in command) + "\n")
        subprocess.run(command, cwd=ROOT, env=environment, stdout=output, stderr=subprocess.STDOUT, check=True)


def tool_version(executable):
    return subprocess.check_output([str(executable), "--version"], text=True, stderr=subprocess.STDOUT).strip()


def read_cache():
    result = {}
    cache = BUILD / "CMakeCache.txt"
    if cache.exists():
        for line in cache.read_text().splitlines():
            if line and not line.startswith(("#", "//")) and "=" in line and ":" in line.split("=", 1)[0]:
                key_type, value = line.split("=", 1)
                result[key_type.split(":", 1)[0]] = value
    return result


def source_manifest():
    weights = {}
    for relative in sorted(set(re.findall(r"weights/[\w]+\.tza", (SOURCE / "CMakeLists.txt").read_text()))):
        path = SOURCE / relative
        if not path.is_file() or path.stat().st_size < 1024:
            raise RuntimeError(f"Missing real model data (check archive/submodules): {path}")
        with path.open("rb") as stream:
            if stream.read(128).startswith(b"version https://git-lfs.github.com/spec/"):
                raise RuntimeError(f"Git LFS pointer instead of model data: {path}")
        weights[relative] = {"sha256": sha256(path), "bytes": path.stat().st_size}
    if len(weights) != 23:
        raise RuntimeError(f"Expected 23 OIDN 2.5.1 model files, found {len(weights)}")
    if not (SOURCE / "LICENSE.txt").is_file() or not list(ISPC.glob("*LICENSE*")):
        raise RuntimeError("Missing upstream OIDN or ISPC license")
    result = {"archives": ARCHIVES, "oidn_models": weights}
    path = WORK / "sources.json"
    if load_json(path) != result:
        save_json(path, result)
    return result


def installed_files():
    return {
        str(path.relative_to(PREFIX)): sha256(path)
        for path in sorted(PREFIX.rglob("*"))
        if path.is_file()
    }


def validate_install():
    required = [
        "lib/libOpenImageDenoise.a",
        "lib/libOpenImageDenoise_core.a",
        "lib/libOpenImageDenoise_device_cpu.a",
        "include/OpenImageDenoise/oidn.h",
        "include/OpenImageDenoise/oidn.hpp",
        "include/OpenImageDenoise/config.h",
        f"lib/cmake/OpenImageDenoise-{OIDN_VERSION}/OpenImageDenoiseConfig.cmake",
        f"lib/cmake/OpenImageDenoise-{OIDN_VERSION}/OpenImageDenoiseTargets.cmake",
    ]
    for relative in required:
        path = PREFIX / relative
        if not path.is_file() or path.stat().st_size == 0:
            raise RuntimeError(f"Missing installed output: {path}")
        if path.suffix == ".a":
            with path.open("rb") as stream:
                if stream.read(8) != b"!<arch>\n":
                    raise RuntimeError(f"Not a static archive: {path}")
    if list(PREFIX.rglob("*.so*")):
        raise RuntimeError("Unexpected shared library in CPU-only static OIDN prefix")
    config = (PREFIX / "include/OpenImageDenoise/config.h").read_text()
    if "#define OIDN_STATIC_LIB" not in config or "#define OIDN_DEVICE_CPU" not in config:
        raise RuntimeError("Installed config.h does not describe CPU-only static OIDN")
    for device in ("SYCL", "CUDA", "HIP", "METAL"):
        if re.search(r"^\s*#\s*define OIDN_DEVICE_" + device + r"\b", config, re.MULTILINE):
            raise RuntimeError(f"Unexpected enabled GPU backend: {device}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jobs", type=int, choices=(1,), default=1, help="compile jobs (limited to 1 for this low-memory host)")
    args = parser.parse_args()
    if sys.version_info < (3, 12):
        parser.error("Python 3.12 or newer is required for safe archive extraction")
    if platform.system() != "Linux" or platform.machine() not in ("x86_64", "amd64"):
        parser.error("These pinned SDK archives target Linux x86_64")
    tools = {}
    for name in ("cmake", "make", "cc", "c++"):
        executable = shutil.which(name)
        if not executable:
            raise RuntimeError(f"Required build tool is missing: {name}")
        tools[name] = str(Path(executable).resolve())

    WORK.mkdir(parents=True, exist_ok=True)
    with (WORK / "bootstrap.lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("Another OIDN bootstrap is already running") from None
        unpack("oidn", SOURCE)
        unpack("ispc", ISPC)
        sources = source_manifest()
        ispc = ISPC / "bin" / "ispc"
        versions = {name: tool_version(path) for name, path in tools.items() if name != "make"}
        versions["ispc"] = tool_version(ispc)
        if not re.search(r"\b1\.30\.0\b", versions["ispc"]):
            raise RuntimeError("The extracted ISPC compiler is not version 1.30.0")
        options = {
            "CMAKE_BUILD_TYPE": "Release",
            "CMAKE_C_COMPILER": tools["cc"],
            "CMAKE_CXX_COMPILER": tools["c++"],
            "CMAKE_INSTALL_PREFIX": str(PREFIX),
            "CMAKE_INSTALL_LIBDIR": "lib",
            "CMAKE_POSITION_INDEPENDENT_CODE": "ON",
            "CMAKE_EXPORT_COMPILE_COMMANDS": "ON",
            "ISPC_EXECUTABLE": str(ispc),
            "OIDN_STATIC_LIB": "ON",
            "OIDN_DEVICE_CPU": "ON",
            "OIDN_DEVICE_SYCL": "OFF",
            "OIDN_DEVICE_CUDA": "OFF",
            "OIDN_DEVICE_HIP": "OFF",
            "OIDN_DEVICE_METAL": "OFF",
            "OIDN_APPS": "OFF",
            "OIDN_FILTER_RT": "ON",
            "OIDN_FILTER_RTLIGHTMAP": "ON",
            "OIDN_INSTALL_DEPENDENCIES": "OFF",
        }
        inputs = {
            "script_sha256": sha256(Path(__file__)),
            "sources": sources,
            "tools": versions,
            "options": options,
        }
        stamp = WORK / "installed.json"
        previous = load_json(stamp)
        cache = BUILD / "CMakeCache.txt"
        if previous and previous.get("inputs") == inputs and cache.exists():
            try:
                validate_install()
                if previous.get("cache_sha256") == sha256(cache) and previous.get("installed_files") == installed_files():
                    print(f"OIDN {OIDN_VERSION} CPU static installation is already complete: {PREFIX}", flush=True)
                    return
            except RuntimeError:
                pass

        BUILD.mkdir(parents=True, exist_ok=True)
        print(f"Build logs: {WORK}", flush=True)
        configure = [tools["cmake"], "-S", str(SOURCE), "-B", str(BUILD), "-G", "Unix Makefiles"]
        configure += [f"-D{key}={value}" for key, value in options.items()]
        run(configure, WORK / "configure.log")
        actual = read_cache()
        for key, expected in options.items():
            if actual.get(key) != expected:
                raise RuntimeError(f"Unexpected CMake cache value for {key}: {actual.get(key)!r}")
        if actual.get("CMAKE_HOME_DIRECTORY") != str(SOURCE):
            raise RuntimeError("CMake cache belongs to another source directory")
        run([tools["cmake"], "--build", str(BUILD), "--parallel", str(args.jobs)], WORK / "build.log")
        run([tools["cmake"], "--install", str(BUILD)], WORK / "install.log")
        validate_install()
        save_json(stamp, {
            "inputs": inputs,
            "cache_sha256": sha256(cache),
            "tbb_cmake_directory": actual.get("TBB_DIR"),
            "installed_files": installed_files(),
        })
        print(f"Installed OIDN {OIDN_VERSION} CPU static libraries: {PREFIX}", flush=True)
        print("CMake: find_package(Threads REQUIRED); find_package(OpenImageDenoise 2.5.1 CONFIG REQUIRED)", flush=True)
        print("Link target: OpenImageDenoise (transitive system TBB::tbb, Threads::Threads, dl)", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, subprocess.CalledProcessError, tarfile.TarError) as error:
        print(f"OIDN bootstrap failed: {error}\nSee logs/downloads in {WORK}", file=sys.stderr)
        sys.exit(1)
