#!/usr/bin/env python3
"""Build pinned OpenSSL 3.5.9 static PIC libraries for Linux x86_64.

Run from any directory: python3 /path/to/tenon/tools/build_openssl.py [--jobs 1].
Requires Python 3.12+, Perl, GNU make, a C compiler and GNU binutils. Complete
upstream sources live in third_party/openssl; archives, manifests, logs and the
out-of-tree release build stay in build-deps/openssl. The local installation is
third_party/install/linux-x86_64/openssl. No system packages are changed.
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
import tempfile
import time
import urllib.error
import urllib.request


ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "build-deps/openssl"
BUILD = WORK / "build"
SOURCE = ROOT / "third_party/openssl"
PREFIX = ROOT / "third_party/install/linux-x86_64/openssl"
VERSION = "3.5.9"
REVISION = "45e844fa2a14ec92d146bd8f5778ac130b6625fb"
ARCHIVE = {
    "repository": "https://github.com/openssl/openssl",
    "version": VERSION,
    "revision": REVISION,
    "url": f"https://codeload.github.com/openssl/openssl/tar.gz/{REVISION}",
    "filename": f"openssl-{REVISION}.tar.gz",
    "root": f"openssl-{REVISION}",
    "bytes": 53468565,
    "sha256": "f54250b21795bb01240f3f9b42c384868d04460e339e39275aaaf93487f2d903",
}
# Upstream release commit timestamp; OpenSSL's buildinfo generator honors it.
SOURCE_DATE_EPOCH = "1790690700"


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write_if_changed(path, data):
    if isinstance(data, str):
        data = data.encode("utf-8")
    if path.is_file() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(path)


def write_json(path, value):
    write_if_changed(path, json.dumps(value, indent=2, sort_keys=True) + "\n")


def read_json(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def download():
    directory = WORK / "downloads"
    directory.mkdir(parents=True, exist_ok=True)
    archive = directory / ARCHIVE["filename"]
    if not archive.exists():
        partial = archive.with_name(archive.name + ".part")
        for attempt in range(3):
            print(f"Downloading OpenSSL {VERSION} (attempt {attempt + 1}/3)", flush=True)
            try:
                request = urllib.request.Request(
                    ARCHIVE["url"], headers={"User-Agent": "Tenon-OpenSSL-bootstrap/1"}
                )
                with urllib.request.urlopen(request, timeout=45) as response, partial.open("wb") as output:
                    received = 0
                    while chunk := response.read(1024 * 1024):
                        received += len(chunk)
                        if received > ARCHIVE["bytes"]:
                            raise RuntimeError("OpenSSL download exceeded the pinned archive size")
                        output.write(chunk)
                if partial.stat().st_size != ARCHIVE["bytes"] or sha256(partial) != ARCHIVE["sha256"]:
                    raise RuntimeError("Downloaded OpenSSL archive failed size/SHA-256 validation")
                partial.replace(archive)
                break
            except (OSError, urllib.error.URLError):
                if attempt == 2:
                    raise
                time.sleep(2)
            finally:
                partial.unlink(missing_ok=True)
    if archive.stat().st_size != ARCHIVE["bytes"] or sha256(archive) != ARCHIVE["sha256"]:
        raise RuntimeError(f"Cached archive failed size/SHA-256 validation: {archive}")
    write_if_changed(archive.with_name(archive.name + ".sha256"),
                     f'{ARCHIVE["sha256"]}  {archive.name}\n')
    print(f"Verified source archive: {ARCHIVE['sha256']}", flush=True)
    return archive


def acquire_source(archive):
    """Extract every upstream member and verify every source byte on each run."""
    with tarfile.open(archive, "r:gz") as bundle:
        members = bundle.getmembers()
        for member in members:
            path = PurePosixPath(member.name)
            if (path.is_absolute() or ".." in path.parts or not path.parts
                    or path.parts[0] != ARCHIVE["root"]):
                raise RuntimeError(f"Unexpected archive path: {member.name}")
            if not (member.isfile() or member.isdir() or member.issym()):
                raise RuntimeError(f"Unsupported archive member: {member.name}")
        if not SOURCE.exists():
            SOURCE.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(prefix="extract-", dir=WORK) as temporary:
                bundle.extractall(temporary, members=members, filter="data")
                (Path(temporary) / ARCHIVE["root"]).rename(SOURCE)

        records = []
        for member in members:
            relative = PurePosixPath(member.name).relative_to(ARCHIVE["root"]).as_posix()
            if relative == ".":
                continue
            path = SOURCE / relative
            if member.isdir():
                if path.is_symlink() or not path.is_dir():
                    raise RuntimeError(f"Missing/modified source directory: {path}")
            elif member.issym():
                if not path.is_symlink() or os.readlink(path) != member.linkname:
                    raise RuntimeError(f"Missing/modified source symlink: {path}")
                records.append({"path": relative, "symlink": member.linkname})
            else:
                with bundle.extractfile(member) as original:
                    expected = hashlib.file_digest(original, "sha256").hexdigest()
                if path.is_symlink() or not path.is_file() or sha256(path) != expected:
                    raise RuntimeError(f"Missing/modified upstream source (preserve local changes): {path}")
                records.append({"path": relative, "bytes": member.size, "sha256": expected})

    version = (SOURCE / "VERSION.dat").read_text()
    for name, expected in (("MAJOR", "3"), ("MINOR", "5"), ("PATCH", "9"), ("PRE_RELEASE_TAG", "")):
        if not re.search(rf"^{name}={expected}$", version, re.MULTILINE):
            raise RuntimeError("Pinned source does not describe the expected OpenSSL release")
    records.sort(key=lambda record: record["path"])
    tree_digest = hashlib.sha256(json.dumps(records, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    identity = dict(ARCHIVE, source_directory=str(SOURCE.relative_to(ROOT)),
                    source_tree_sha256=tree_digest, files=len(records))
    write_json(SOURCE / "TENON_SOURCE.json", identity)
    write_json(WORK / "sources.json", dict(identity, entries=records))
    print(f"Verified complete OpenSSL {VERSION} sources ({len(records)} files/symlinks)", flush=True)
    return identity


def build_environment(tools):
    environment = os.environ.copy()
    # Configure and GNU make otherwise inherit flags that can change ABI,
    # optimization, paths, or parallelism without appearing in the build stamp.
    for name in ("CC", "CXX", "CPP", "CFLAGS", "CXXFLAGS", "CPPFLAGS", "LDFLAGS",
                 "LDLIBS", "AR", "ARFLAGS", "RANLIB", "CROSS_COMPILE", "MAKEFLAGS",
                 "MFLAGS", "MAKEOVERRIDES", "MAKELEVEL", "DESTDIR", "INSTALLTOP",
                 "OPENSSL_LOCAL_CONFIG_DIR", "CONFIGURE_ARGS", "CPATH", "C_INCLUDE_PATH",
                 "CPLUS_INCLUDE_PATH", "LIBRARY_PATH", "COMPILER_PATH", "GCC_EXEC_PREFIX"):
        environment.pop(name, None)
    overrides = {
        "CC": tools["cc"], "AR": tools["ar"], "RANLIB": tools["ranlib"], "ARFLAGS": "qcD",
        "LC_ALL": "C", "TZ": "UTC", "SOURCE_DATE_EPOCH": SOURCE_DATE_EPOCH,
        "CFLAGS": f"-O2 -g0 -fPIC -march=x86-64 -mtune=generic -ffile-prefix-map={ROOT}=.",
    }
    environment.update(overrides)
    return environment, overrides


def run(command, log, environment):
    command = [str(value) for value in command]
    print("+ " + shlex.join(command), flush=True)
    with log.open("a", buffering=1) as output:
        output.write("\n$ " + shlex.join(command) + "\n")
        try:
            subprocess.run(command, cwd=BUILD, env=environment, stdout=output,
                           stderr=subprocess.STDOUT, check=True)
        except subprocess.CalledProcessError as error:
            raise RuntimeError(f"Command failed ({error.returncode}); see {log}") from error


def validate_config(tools, environment):
    query = (
        'use configdata; use JSON::PP; print encode_json({'
        'target=>$configdata::config{target},prefix=>$configdata::config{prefix},'
        'libdir=>$configdata::config{libdir},CFLAGS=>$configdata::config{CFLAGS},'
        'disabled=>[sort keys %configdata::disabled]});'
    )
    config = json.loads(subprocess.check_output(
        [tools["perl"], "-I.", "-e", query], cwd=BUILD, env=environment, text=True
    ))
    for key, expected in (("target", "linux-x86_64"), ("prefix", str(PREFIX)), ("libdir", "lib")):
        if config.get(key) != expected:
            raise RuntimeError(f"Unexpected OpenSSL configuration {key}: {config.get(key)!r}")
    for option in ("shared", "module", "tests", "apps", "docs"):
        if option not in config["disabled"]:
            raise RuntimeError(f"OpenSSL feature should be disabled: {option}")
    flags = shlex.split(" ".join(config["CFLAGS"]))
    if "-fPIC" not in flags or "-g0" not in flags:
        raise RuntimeError("OpenSSL must use PIC with debug information disabled")
    write_json(WORK / "configuration.json", config)


def installed_files():
    return {str(path.relative_to(PREFIX)): {"sha256": sha256(path), "bytes": path.stat().st_size}
            for path in sorted(PREFIX.rglob("*")) if path.is_file()}


def validate_install():
    required = (
        "include/openssl/ssl.h", "include/openssl/crypto.h", "include/openssl/opensslv.h",
        "include/openssl/configuration.h", "include/openssl/opensslconf.h",
        "lib/libssl.a", "lib/libcrypto.a", "lib/pkgconfig/openssl.pc",
        "lib/pkgconfig/libssl.pc", "lib/pkgconfig/libcrypto.pc",
        "lib/cmake/OpenSSL/OpenSSLConfig.cmake", "lib/cmake/OpenSSL/OpenSSLConfigVersion.cmake",
    )
    for relative in required:
        path = PREFIX / relative
        if not path.is_file() or path.stat().st_size == 0:
            raise RuntimeError(f"Missing installed output: {path}")
        if path.suffix == ".a":
            with path.open("rb") as stream:
                if stream.read(8) != b"!<arch>\n":
                    raise RuntimeError(f"Not a real static archive: {path}")
    for path in PREFIX.rglob("*"):
        if path.is_file() and (".so" in path.name or path.suffix in (".dll", ".dylib")):
            raise RuntimeError(f"Unexpected shared library/module: {path}")
    header = (PREFIX / "include/openssl/opensslv.h").read_text()
    if not re.search(r'^#\s*define OPENSSL_VERSION_STR "3\.5\.9"$', header, re.MULTILINE):
        raise RuntimeError("Installed OpenSSL headers have the wrong version")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jobs", type=int, default=1, help="parallel compile jobs (default: 1)")
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    if sys.version_info < (3, 12):
        parser.error("Python 3.12+ is required for safe archive extraction")
    if platform.system() != "Linux" or platform.machine().lower() not in ("x86_64", "amd64"):
        parser.error("This build targets Linux x86_64")
    tools = {}
    for name in ("perl", "make", "cc", "ar", "ranlib"):
        executable = shutil.which(name)
        if not executable:
            raise RuntimeError(f"Required build tool is missing: {name}")
        tools[name] = str(Path(executable).resolve())
    environment, overrides = build_environment(tools)
    versions = {}
    for name, executable in tools.items():
        options = ["-e", 'printf "perl %vd\\n", $^V;'] if name == "perl" else ["--version"]
        versions[name] = subprocess.check_output([executable, *options], env=environment,
                                                 text=True, stderr=subprocess.STDOUT).strip()

    WORK.mkdir(parents=True, exist_ok=True)
    with (WORK / "bootstrap.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("Another OpenSSL bootstrap is running") from None
        source = acquire_source(download())
        configure = [tools["perl"], str(SOURCE / "Configure"), "linux-x86_64", "--release",
                     f"--prefix={PREFIX}", "--libdir=lib", "no-shared", "no-module",
                     "no-tests", "no-apps", "no-docs"]
        inputs = {"script_sha256": sha256(Path(__file__)), "source": source, "tools": tools,
                  "tool_versions": versions, "environment": overrides, "configure": configure}
        owner = {"dependency": "openssl", "revision": REVISION}
        configured_path = WORK / "configured.json"
        configured = read_json(configured_path)
        configdata = BUILD / "configdata.pm"
        valid_config = (configured is not None and configured.get("inputs") == inputs
                        and configdata.is_file() and (BUILD / "Makefile").is_file()
                        and configured.get("configdata_sha256") == sha256(configdata))
        stamp_path = WORK / "installed.json"
        stamp = read_json(stamp_path)
        if valid_config and stamp and stamp.get("inputs") == inputs:
            try:
                validate_config(tools, environment)
                validate_install()
                if stamp.get("installed_files") == installed_files():
                    print(f"OpenSSL {VERSION} static PIC installation is already complete: {PREFIX}", flush=True)
                    return
            except RuntimeError:
                pass

        if not valid_config:
            if BUILD.exists():
                if read_json(BUILD / ".tenon-build.json") != owner:
                    raise RuntimeError(f"Refusing to replace an unrecognized build directory: {BUILD}")
                shutil.rmtree(BUILD)
            BUILD.mkdir(parents=True)
            write_json(BUILD / ".tenon-build.json", owner)
            run(configure, WORK / "configure.log", environment)
            validate_config(tools, environment)
            write_json(configured_path, {"inputs": inputs, "configdata_sha256": sha256(configdata)})

        print(f"Build logs: {WORK}", flush=True)
        run([tools["make"], f"-j{args.jobs}", "build_libs"], WORK / "build.log", environment)
        if PREFIX.exists() and read_json(PREFIX / ".tenon-install.json") != owner:
            raise RuntimeError(f"Refusing to install over an unrecognized directory: {PREFIX}")
        PREFIX.mkdir(parents=True, exist_ok=True)
        write_json(PREFIX / ".tenon-install.json", owner)
        # Upstream install_dev installs headers, archives, pkg-config and CMake
        # exports without building/installing programs, modules or manuals.
        run([tools["make"], "-j1", "install_dev"], WORK / "install.log", environment)
        write_if_changed(PREFIX / "share/licenses/openssl/LICENSE.txt", (SOURCE / "LICENSE.txt").read_bytes())
        validate_install()
        write_json(stamp_path, {"inputs": inputs, "installed_files": installed_files()})
        for name in ("libssl.a", "libcrypto.a"):
            library = PREFIX / "lib" / name
            print(f"Installed {library}: {library.stat().st_size} bytes; SHA-256 {sha256(library)}", flush=True)
        print(f"OpenSSL {VERSION} static PIC installation complete: {PREFIX}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, subprocess.CalledProcessError, tarfile.TarError) as error:
        print(f"OpenSSL bootstrap failed: {error}\nSee logs/cache in {WORK}", file=sys.stderr)
        sys.exit(1)
