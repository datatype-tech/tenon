#!/usr/bin/env python3
"""Build the pinned Steam Audio 4.8.1 CPU-only static SDK on Linux x86-64.

Run from any directory: python3 tools/build_steam_audio.py [--jobs 1].
Sources are complete upstream archives in third_party/{steam_audio,flatbuffers,
pffft,libmysofa}; downloads, checksums, manifests, logs and out-of-tree builds
live in build-deps/steam_audio. See third_party/steam_audio/TENON_BUILD.md.
Only Python's standard library, CMake, make, GCC/G++ and zlib-dev are required.
"""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import shlex
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request


ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "build-deps/steam_audio"
PREFIX = ROOT / "third_party/install/linux-x86_64/steam_audio"
SOURCES = (
    {
        "name": "steam_audio", "repository": "ValveSoftware/steam-audio",
        "revision": "0da18255cca520771f363ee01f100572b39a308e", "version": "4.8.1",
        "archive": "steam-audio-0da18255cca520771f363ee01f100572b39a308e.tar.gz",
        "sha256": "e769e43ea2392a7540b6b50588a710d7c674c975a30a8a80a1af85b4d32bd90f",
    },
    {
        "name": "flatbuffers", "repository": "google/flatbuffers",
        "revision": "6df40a2471737b27271bdd9b900ab5f3aec746c7", "version": "1.12.0",
        "archive": "flatbuffers-6df40a2471737b27271bdd9b900ab5f3aec746c7.tar.gz",
        "sha256": "4aa372a30703e1801514c95281966bbd7c8fb4029ab73af0d911d43ef1d3ab11",
    },
    {
        "name": "pffft", "repository": "marton78/pffft",
        "revision": "e0bf595c98ded55cc457a371c1b29c8cab552628",
        "archive": "pffft-e0bf595c98ded55cc457a371c1b29c8cab552628.tar.gz",
        "sha256": "d80286fbbe128fcad14140d7c77e27d063c2388a898c130f7c2d63c25b55cdcd",
    },
    {
        "name": "libmysofa", "repository": "hoene/libmysofa",
        "revision": "dd315a8ec1fee7193d40e4a59b12c5590a4a918c", "version": "1.3.3",
        "archive": "libmysofa-dd315a8ec1fee7193d40e4a59b12c5590a4a918c.tar.gz",
        "sha256": "39362f7caa3e2e3cf89d24d1c1396eff1b4edc01223e6e967f2232db8fb38fa6",
    },
)

# Local build-only changes. All original files remain in the verified archives.
# Apply exactly once on pristine upstream text; never rewrite other source edits.
PATCHES = {
    "steam_audio": {
        "core/src/core/CMakeLists.txt": (
            (
                "set(FMOD_INCLUDE_DIR ${CMAKE_HOME_DIRECTORY}/../fmod/include/phonon)",
                '# Tenon: make upstream integration copies optional for standalone builds.\n'
                'option(STEAMAUDIO_COPY_INTEGRATIONS "Copy core outputs to integrations." ON)\n'
                'if (STEAMAUDIO_COPY_INTEGRATIONS)\n\n'
                'set(FMOD_INCLUDE_DIR ${CMAKE_HOME_DIRECTORY}/../fmod/include/phonon)',
            ),
            (
                "#\n# INSTALL\n#",
                "endif() # STEAMAUDIO_COPY_INTEGRATIONS (Tenon)\n\n#\n# INSTALL\n#",
            ),
        ),
        "core/build/FindMySOFA.cmake": (
            (
                "set(ZLIB_ROOT ${CMAKE_HOME_DIRECTORY}/deps/zlib/lib/${IPL_BIN_SUBDIR}/release) # look here first\n"
                "set(ZLIB_INCLUDE_DIR ${CMAKE_HOME_DIRECTORY}/deps/zlib/include) # deps/zlib is structured differently than a typical zlib install root, so point to this explicitly",
                "# Tenon: honor explicit external zlib paths in standalone builds.\n"
                "if (NOT ZLIB_ROOT)\n"
                "\tset(ZLIB_ROOT ${CMAKE_HOME_DIRECTORY}/deps/zlib/lib/${IPL_BIN_SUBDIR}/release)\n"
                "endif()\n"
                "if (NOT ZLIB_INCLUDE_DIR)\n"
                "\tset(ZLIB_INCLUDE_DIR ${CMAKE_HOME_DIRECTORY}/deps/zlib/include)\n"
                "endif()",
            ),
        ),
    },
}


def sha256(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def write_if_changed(path, content):
    data = content.encode("utf-8") if isinstance(content, str) else content
    if path.is_file() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(path)


def write_json(path, value):
    write_if_changed(path, json.dumps(value, indent=2, sort_keys=True) + "\n")


def patch_text(name, relative, data):
    for before, after in PATCHES.get(name, {}).get(relative, ()):
        before, after = before.encode(), after.encode()
        if data.count(before) != 1:
            raise RuntimeError(f"Upstream patch context changed: {name}/{relative}")
        data = data.replace(before, after, 1)
    return data


def acquire_source(spec):
    """Verify the archive, extract every member, then apply build-only changes."""
    name = spec["name"]
    destination = ROOT / "third_party" / name
    archive = WORK / "downloads" / spec["archive"]
    archive.parent.mkdir(parents=True, exist_ok=True)
    url = f'https://codeload.github.com/{spec["repository"]}/tar.gz/{spec["revision"]}'
    if not archive.exists():
        print(f"Downloading {name}: {url}", flush=True)
        partial = archive.with_name(archive.name + ".part")
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "Tenon-SteamAudio-build"})
            with urllib.request.urlopen(request, timeout=120) as response, partial.open("wb") as output:
                shutil.copyfileobj(response, output, 1024 * 1024)
            if sha256(partial) != spec["sha256"]:
                raise RuntimeError(f"SHA-256 mismatch downloading {name}")
            partial.replace(archive)
        finally:
            partial.unlink(missing_ok=True)
    if sha256(archive) != spec["sha256"]:
        raise RuntimeError(f"SHA-256 mismatch: {archive}; remove it to download again")
    write_if_changed(archive.with_name(archive.name + ".sha256"), f'{spec["sha256"]}  {archive.name}\n')

    with tarfile.open(archive, "r:gz") as source:
        members = source.getmembers()
        top = members[0].name.split("/")[0]
        for member in members:
            path = PurePosixPath(member.name)
            if path.is_absolute() or ".." in path.parts or path.parts[0] != top:
                raise RuntimeError(f"Invalid archive path: {member.name}")
            if not (member.isfile() or member.isdir() or member.issym()):
                raise RuntimeError(f"Unsupported archive member: {member.name}")
        fresh = not destination.exists()
        if fresh:
            # Publish only a complete tree. Failed extraction leaves no source stamp.
            with tempfile.TemporaryDirectory(prefix=f"extract-{name}-", dir=WORK) as temporary:
                source.extractall(temporary, filter="data")
                extracted = Path(temporary) / top
                for relative in PATCHES.get(name, {}):
                    path = extracted / relative
                    path.write_bytes(patch_text(name, relative, path.read_bytes()))
                extracted.rename(destination)

        # Every tracked upstream member must still be present. Validate contents on
        # each invocation so installed caches cannot mask source modifications.
        records = []
        for member in members:
            relative = PurePosixPath(member.name).relative_to(top).as_posix()
            if relative == ".":
                continue
            path = destination / relative
            if member.isdir():
                if not path.is_dir():
                    raise RuntimeError(f"Missing upstream directory: {path}")
                continue
            if member.issym():
                if not path.is_symlink() or os.readlink(path) != member.linkname:
                    raise RuntimeError(f"Changed upstream symlink: {path}")
                records.append({"path": relative, "symlink": member.linkname})
                continue
            with source.extractfile(member) as original:
                data = original.read()
            expected = patch_text(name, relative, data)
            if not path.is_file() or path.is_symlink() or sha256(path) != hashlib.sha256(expected).hexdigest():
                raise RuntimeError(f"Missing/modified source: {path}; preserve local changes before restoring it")
            records.append({"path": relative, "sha256": hashlib.sha256(expected).hexdigest(),
                            "upstream_sha256": hashlib.sha256(data).hexdigest()})
    manifest = dict(spec, url=url, source_directory=str(destination.relative_to(ROOT)), files=records)
    write_json(WORK / "sources" / f"{name}.json", manifest)
    write_json(destination / "TENON_SOURCE.json", {key: value for key, value in manifest.items() if key != "files"})
    print(f"Verified complete {name} sources ({len(records)} files/symlinks).", flush=True)
    return manifest


def run(command, env):
    print("+ " + shlex.join([str(value) for value in command]), flush=True)
    subprocess.run(command, cwd=ROOT, env=env, check=True)


def copy_file(source, destination):
    if destination.is_file() and sha256(source) == sha256(destination):
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)


def build(args, env):
    common = [
        "-G", "Unix Makefiles", "-DCMAKE_BUILD_TYPE=Release", "-DBUILD_SHARED_LIBS=OFF",
        "-DCMAKE_POSITION_INDEPENDENT_CODE=ON", "-DCMAKE_INSTALL_LIBDIR=lib",
        f"-DCMAKE_INSTALL_PREFIX={PREFIX}", "-DCMAKE_C_COMPILER=gcc", "-DCMAKE_CXX_COMPILER=g++",
        "-DCMAKE_C_FLAGS=-march=x86-64 -mtune=generic",
        "-DCMAKE_CXX_FLAGS=-march=x86-64 -mtune=generic",
    ]
    cmake_version = subprocess.check_output(["cmake", "--version"], text=True, env=env).split()[2]
    if int(cmake_version.split(".")[0]) >= 4:
        common.append("-DCMAKE_POLICY_VERSION_MINIMUM=3.5")

    def target(name, source, target_name, options):
        directory = WORK / "build" / name
        run(["cmake", "-S", source, "-B", directory, *common, *options], env)
        run(["cmake", "--build", directory, "--target", target_name, "--parallel", str(args.jobs)], env)
        return directory

    flatbuffers = target("flatbuffers", ROOT / "third_party/flatbuffers", "flatc", [
        "-DFLATBUFFERS_BUILD_FLATC=ON", "-DFLATBUFFERS_BUILD_FLATLIB=OFF",
        "-DFLATBUFFERS_BUILD_FLATHASH=OFF", "-DFLATBUFFERS_BUILD_TESTS=OFF",
        "-DFLATBUFFERS_BUILD_GRPCTEST=OFF", "-DFLATBUFFERS_BUILD_SHAREDLIB=OFF",
        # 1.12 predates GCC 13; do not promote its new diagnostic warnings to errors.
        "-DCMAKE_CXX_FLAGS_RELEASE=-O2 -DNDEBUG -Wno-error",
    ])
    copy_file(flatbuffers / "flatc", PREFIX / "bin/flatc")
    for header in (ROOT / "third_party/flatbuffers/include/flatbuffers").rglob("*"):
        if header.is_file():
            copy_file(header, PREFIX / "include/flatbuffers" / header.relative_to(ROOT / "third_party/flatbuffers/include/flatbuffers"))

    pffft = target("pffft", ROOT / "third_party/pffft", "PFFFT", [
        "-DPFFFT_USE_TYPE_FLOAT=ON", "-DPFFFT_USE_TYPE_DOUBLE=OFF", "-DPFFFT_USE_FFTPACK=OFF",
        "-DPFFFT_USE_BENCH_GREEN=OFF", "-DPFFFT_USE_BENCH_KISS=OFF", "-DPFFFT_USE_BENCH_POCKET=OFF",
        "-DPFFFT_USE_BENCH_FFTW=OFF", "-DPFFFT_USE_BENCH_MKL=OFF",
        "-DTARGET_C_ARCH=none", "-DTARGET_CXX_ARCH=none",
        "-DCMAKE_DISABLE_FIND_PACKAGE_PAPI=ON", "-DCMAKE_DISABLE_FIND_PACKAGE_MIPP=ON",
    ])
    copy_file(pffft / "libpffft.a", PREFIX / "lib/libpffft.a")
    for header in ("pffft.h", "pffft.hpp"):
        copy_file(ROOT / "third_party/pffft" / header, PREFIX / "include" / header)

    zlib_options = [f"-DZLIB_LIBRARY={args.zlib_library}", f"-DZLIB_INCLUDE_DIR={args.zlib_include_dir}", "-DZLIB_USE_STATIC_LIBS=ON"]
    mysofa = target("libmysofa", ROOT / "third_party/libmysofa", "mysofa-static", [
        "-DBUILD_STATIC_LIBS=ON", "-DBUILD_TESTS=OFF", "-DCMAKE_C_FLAGS=-march=x86-64 -mtune=generic -fPIC",
        *zlib_options,
    ])
    copy_file(mysofa / "src/libmysofa.a", PREFIX / "lib/libmysofa.a")
    copy_file(ROOT / "third_party/libmysofa/src/hrtf/mysofa.h", PREFIX / "include/mysofa.h")
    copy_file(mysofa / "src/mysofa_export.h", PREFIX / "include/mysofa_export.h")

    steam = target("phonon", ROOT / "third_party/steam_audio/core", "phonon", [
        *[f"-DSTEAMAUDIO_ENABLE_{feature}=OFF" for feature in
          ("IPP", "MKL", "EMBREE", "RADEONRAYS", "TRUEAUDIONEXT", "FFTS", "AVX", "OCTAVE_BANDS")],
        *[f"-DSTEAMAUDIO_BUILD_{feature}=OFF" for feature in
          ("TESTS", "ITESTS", "BENCHMARKS", "SAMPLES", "DOCS", "CSHARP_BINDINGS")],
        "-DSTEAMAUDIO_COPY_INTEGRATIONS=OFF", "-DSTEAMAUDIO_PROFILING_TOOL=None",
        f"-DPFFFT_INCLUDE_DIR={PREFIX / 'include'}", f"-DPFFFT_LIBRARY={PREFIX / 'lib/libpffft.a'}",
        f"-DMySOFA_INCLUDE_DIR={PREFIX / 'include'}", f"-DMySOFA_LIBRARY={PREFIX / 'lib/libmysofa.a'}",
        f"-DFlatBuffers_INCLUDE_DIR={PREFIX / 'include'}", f"-DFlatBuffers_EXECUTABLE={PREFIX / 'bin/flatc'}",
        *zlib_options,
    ])
    # Upstream Linux install requires libphonon.so.dbg even for static builds.
    # Stage precisely the archive and its three public headers instead.
    copy_file(steam / "src/core/libphonon.a", PREFIX / "lib/libphonon.a")
    for header in ("phonon.h", "phonon_interfaces.h"):
        copy_file(ROOT / "third_party/steam_audio/core/src/core" / header, PREFIX / "include" / header)
    copy_file(steam / "src/core/phonon_version.h", PREFIX / "include/phonon_version.h")

    licenses = {
        "steam_audio/LICENSE.md": "steam_audio/LICENSE.md",
        "steam_audio/core/THIRDPARTY.md": "steam_audio/THIRDPARTY.md",
        "flatbuffers/LICENSE.txt": "flatbuffers/LICENSE.txt",
        "pffft/LICENSE.txt": "pffft/LICENSE.txt",
        "libmysofa/LICENSE": "libmysofa/LICENSE",
    }
    for source, destination in licenses.items():
        copy_file(ROOT / "third_party" / source, PREFIX / "share/licenses" / destination)
    # These bundled implementations carry additional notices in their source.
    for relative in ("hrtf/kdtree.c", "resampler/speex_resampler.c"):
        source = ROOT / "third_party/libmysofa/src" / relative
        text = source.read_text()
        notice = text[:text.index("*/") + 2] + "\n"
        write_if_changed(PREFIX / "share/licenses/libmysofa" / (source.stem + "-notice.txt"), notice)
    for header in ("arch.h", "stack_alloc.h", "speex_resampler.h"):
        copy_file(ROOT / "third_party/libmysofa/src/resampler" / header,
                  PREFIX / "share/licenses/libmysofa" / header)
    for source in sorted((ROOT / "third_party/flatbuffers/grpc/src/compiler").iterdir()):
        if source.suffix in (".h", ".cc"):
            text = source.read_text()
            write_if_changed(PREFIX / "share/licenses/flatbuffers/grpc" / (source.name + "-notice.txt"),
                             text[:text.index("*/") + 2] + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--jobs", type=int, default=1, help="parallel compile jobs (default: 1)")
    parser.add_argument("--zlib-library", type=Path, default=Path("/usr/lib/x86_64-linux-gnu/libz.a"), help="existing external static zlib archive")
    parser.add_argument("--zlib-include-dir", type=Path, default=Path("/usr/include"), help="directory containing matching zlib.h and zconf.h")
    parser.add_argument("--sources-only", action="store_true", help="download/verify the complete source trees without compiling")
    parser.add_argument("--rebuild", action="store_true", help="ignore the installed-file cache and run incremental CMake builds")
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    if sys.platform != "linux" or platform.machine().lower() not in ("x86_64", "amd64"):
        parser.error("this build script supports a native Linux x86-64 host only")
    WORK.mkdir(parents=True, exist_ok=True)
    # A second invocation must not configure or stage the same files concurrently.
    with (WORK / "build.lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("another Steam Audio build is already running") from None
        for spec in SOURCES:
            acquire_source(spec)
        write_json(WORK / "sources.json", SOURCES)
        write_if_changed(WORK / "downloads/SHA256SUMS", "".join(f'{spec["sha256"]}  {spec["archive"]}\n' for spec in SOURCES))
        if args.sources_only:
            return
        args.zlib_library = args.zlib_library.resolve()
        args.zlib_include_dir = args.zlib_include_dir.resolve()
        if not args.zlib_library.is_file() or args.zlib_library.suffix != ".a":
            parser.error("--zlib-library must name an existing static .a archive")
        for header in ("zlib.h", "zconf.h"):
            if not (args.zlib_include_dir / header).is_file():
                parser.error(f"--zlib-include-dir must contain {header}")
        env = os.environ.copy()
        # Do not inherit host-specific flags or a parent build's parallelism.
        for variable in ("CC", "CXX", "CFLAGS", "CXXFLAGS", "CPPFLAGS", "LDFLAGS", "MAKEFLAGS", "MFLAGS", "CMAKE_BUILD_PARALLEL_LEVEL"):
            env.pop(variable, None)
        env["LC_ALL"] = "C"
        tools = {}
        for executable in ("cmake", "make", "gcc", "g++"):
            path = shutil.which(executable)
            if not path:
                raise RuntimeError(f"Required build tool not found: {executable}")
            tools[executable] = {"path": path, "version": subprocess.check_output([path, "--version"], text=True, env=env).splitlines()[0]}
        inputs = {
            "script_sha256": sha256(Path(__file__)), "platform": "linux-x86_64", "tools": tools,
            "build_document_sha256": sha256(ROOT / "third_party/steam_audio/TENON_BUILD.md")
            if (ROOT / "third_party/steam_audio/TENON_BUILD.md").is_file() else None,
            "source_manifests": {spec["name"]: sha256(WORK / "sources" / f'{spec["name"]}.json') for spec in SOURCES},
            "zlib": {"library": str(args.zlib_library), "sha256": sha256(args.zlib_library),
                     "include_dir": str(args.zlib_include_dir),
                     "headers": {header: sha256(args.zlib_include_dir / header) for header in ("zlib.h", "zconf.h")}},
        }
        stamp = PREFIX / "share/steam_audio/build-manifest.json"
        if stamp.is_file() and not args.rebuild:
            try:
                previous = json.loads(stamp.read_text())
            except (ValueError, UnicodeError):
                previous = {}
            files = previous.get("installed_files", {})
            if previous.get("inputs") == inputs and files and os.access(PREFIX / "bin/flatc", os.X_OK) and all(
                (PREFIX / relative).is_file() and sha256(PREFIX / relative) == digest
                for relative, digest in files.items()
            ):
                print(f"Steam Audio 4.8.1 static SDK is up to date: {PREFIX}", flush=True)
                return
        # Invalidate before building so a failed/partial build can never be cached.
        stamp.unlink(missing_ok=True)
        build(args, env)
        for spec in SOURCES:
            copy_file(ROOT / "third_party" / spec["name"] / "TENON_SOURCE.json", PREFIX / "share/steam_audio/sources" / f'{spec["name"]}.json')
        document = ROOT / "third_party/steam_audio/TENON_BUILD.md"
        if document.is_file():
            copy_file(document, PREFIX / "share/steam_audio/TENON_BUILD.md")
        files = {path.relative_to(PREFIX).as_posix(): sha256(path)
                 for path in sorted(PREFIX.rglob("*")) if path.is_file() and path != stamp}
        write_json(stamp, {
            "inputs": inputs, "installed_files": files,
            "link_libraries_in_order": ["phonon", "pffft", "mysofa", str(args.zlib_library), "m", "dl", "pthread"],
            "notes": ["FlatBuffers is header-only at runtime; flatc is a build tool.",
                      "Static SDK archives are PIC; C++ and Linux system runtimes remain external.",
                      "Embedding in a shared object also requires the external zlib archive to be PIC.",
                      "No optional acceleration libraries or engine integrations were built."],
        })
        print(f"Installed Steam Audio 4.8.1 static SDK: {PREFIX}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, subprocess.CalledProcessError, tarfile.TarError) as error:
        print(f"Steam Audio build failed: {error}", file=sys.stderr)
        sys.exit(1)
