"""Link Bid object files with the matching host, runtime and built-in decoders."""
import concurrent.futures
import hashlib
import os
from pathlib import Path
import shutil
import subprocess

import arm64
import codec
import wasm
from netbuild import network
from cache import bid_key, cached, checked_directory


def tool(name, default):
    exe = shutil.which(os.environ.get(name, default))
    if not exe:
        raise ValueError(f"{default} is required (or set {name})")
    return Path(exe).absolute()


def check(args, work):
    subprocess.run(args, cwd=work, check=True)


def output(args):
    return subprocess.check_output(args, text=True).strip()


def locate(sdk, bid, build):
    portable = sdk / "portable"
    paths = build / "tenon.portable"
    configured = paths.read_text().splitlines() if paths.exists() else []
    def find(key, file, candidates):
        if os.environ.get(key):
            candidates = [Path(os.environ[key]).resolve()]
        for base in candidates:
            if (base / file).is_file():
                return base
        raise ValueError(f"Cannot find {file}. Set {key} to its directory")
    installed = portable / "include"
    fallback = sdk / "build/_deps"
    includes = []
    for i, (name, header) in enumerate([("stb", "stb_image.h"), ("cgltf", "cgltf.h")]):
        roots = [installed] + [Path(p) for p in configured[i:i+1]] + [fallback / (name + "-src")]
        includes.append(find("TENON_" + name.upper() + "_DIR", header, roots))
    includes.append(codec.directory(installed, configured, fallback))
    runtime = find("TENON_BID_RUNTIME", "runtime.h",
                   [portable / "bidrt", bid.resolve().parent.parent / "runtime"] +
                   [Path(p) for p in configured[2:3]])
    headers = [installed, *(Path(p) for p in configured[4:5] if p), Path("/usr/include")]
    if "TENON_VK_INCLUDE" in os.environ:
        headers = [Path(os.environ["TENON_VK_INCLUDE"]).resolve()]
    vk = next((d for d in headers if (d / "vulkan/vulkan_core.h").is_file()), None)
    return runtime, includes, [Path(p) for p in configured[3:4]], vk


def check_layout(sdk, directory):
    headers = (sdk / "portable/player-layout.txt").read_text().splitlines()
    digests = "".join(hashlib.sha256((sdk / item).read_bytes()).hexdigest() for item in headers)
    stamp = "TENON_SDL_" + hashlib.sha256(digests.encode()).hexdigest()
    library = directory / "libtenon_sdl_player.a"
    if not library.is_file() or stamp.encode() not in library.read_bytes():
        raise ValueError("SDL player layout mismatch. Rebuild the engine or install the matching SDK.")


class Compiler:
    def __init__(self, sdk, project, build, target, bid, *, scene=False):
        self.debug = None
        self.bid = tool("BID", bid)
        self.sdk, self.target = sdk, target
        # The host object keys already include the target, command and
        # header digests. A scene-only preview can reuse the game's host.
        self.cache = project / "build" / ".tenon-objects" / target
        self.preview = "-scene" if scene else ""
        self.runtime, self.includes, self.sdl, self.vk = locate(sdk, self.bid, build)
        self.lib = sdk / "portable/lib"
        if not self.lib.is_dir():
            self.lib = build / "lib"
        self.src = sdk / "portable/src"
        self.common = ["-O3", "-std=gnu17", "-DTENON_PORTABLE=1", "-DTENON_BID_BATCH=1", "-ffunction-sections",
                       "-fdata-sections", "-fno-math-errno", "-fno-trapping-math", "-ffp-contract=off"]
        self.common += ["-I" + str(p) for p in (self.src, sdk / "native", self.runtime)]
        for inc in self.includes:
            self.common.extend(["-isystem", str(inc)])
        # Keep diagnostic filenames useful without embedding the developer's
        # checkout, temporary build directory, or the SDK installation path.
        roots = [(self.src, "portable/src"), (sdk / "native", "native"), (self.runtime, "bidrt")]
        roots.extend((inc, "include") for inc in dict.fromkeys(self.includes))
        for directory, label in roots:
            self.common.append(f"-ffile-prefix-map={directory}/=tenon/{label}/")
        self.abi = {"web": "wasm32-wasi", "windows": "windows-x64", "linux": "linux-x64",
                    "linux-arm64": "linux-arm64"}[target]
        self.nm = tool("TENON_NM", "llvm-nm-18")
        if target == "web":
            self.threads = 1 if scene else wasm.workers(project)
            self.common.append("-Dbid_alloc=port_arena_alloc")
            self.sysroot = Path(os.getenv("TENON_WASI_SYSROOT", "/usr")).resolve()
            self.cc = [tool("TENON_WASM_CC", "clang-18"), "--target=wasm32-wasi",
                       "--sysroot=" + str(self.sysroot)]
            self.ld = tool("TENON_WASM_LD", "wasm-ld-18")
            self.opt = tool("TENON_WASM_OPT", "wasm-opt")
        elif target == "windows":
            self.cc = [tool("TENON_WIN_CC", "x86_64-w64-mingw32-gcc")]
        else:
            if target == "linux-arm64":
                arm64.configure(self, tool)
            else:
                if (self.lib / "tenon.portable-target").is_file() and (self.lib / "tenon.portable-target").read_text() != "linux-live":
                    raise ValueError("Use --target linux-arm64 in the ARM64 SDK")
                self.cc = [tool("CC", "cc")]
            check_layout(sdk, self.lib)

    def game(self, work, project, release):
        checked_directory(self.cache.parent.parent, self.cache.name)
        flags = ["--target", self.abi, "--num64", "-O2" if release else "-O1"]
        cached(self.cache, "bid-release" if release else "bid-dev" + self.preview, work, work / "game.o",
               lambda: bid_key(self.bid, flags, project),
               lambda: check([self.bid, "obj", project, *flags, "-o", "game.o"], work))
        symbols = output([self.nm, "-u", work / "game.o"])
        return {line.split()[-1] for line in symbols.splitlines() if line.strip()}

    def host(self, work):
        # All resources are repacked on every build.
        sources = sorted(self.src.glob("*.c"))
        if self.debug:
            sources.append(self.sdk / "editor/ide/probes.c")
        platform = {"web.c": "web", "windows.c": "windows",
                    "disk.c": "linux windows", "options.c": "linux windows", "desktop.c": "linux windows"}
        sources = [s for s in sources if self.target in platform.get(s.name, "windows" if s.name.endswith("_win.c") else self.target).split()]
        sources += sorted((self.sdk / "portable/audio").glob("*.c"))
        sources += [self.sdk / "native/audio" / (name + ".c")
                    for name in ("clip", "clip_stream", "source", "pcm")]
        if self.target != "web":
            sources.append(self.sdk / "native/audio/wave.c")
            sources += sorted((self.sdk / "portable/vk").glob("*.c"))
        sources += sorted((self.sdk / "native/assets").glob("*.c"))
        sources += [self.includes[2] / name for name in codec.SOURCES]
        sources.append(self.runtime / "text.c")
        headers = [self.runtime / name for name in ("runtime.h", "core.c", "collections.c", "math.c")]
        headers.append(self.includes[1] / "cgltf.h")
        headers.append(self.includes[2] / "meshoptimizer.h")
        headers += [self.includes[0] / name for name in ("stb_image.h", "stb_truetype.h", "stb_image_write.h", "stb_vorbis.c")]
        headers += sorted(self.src.glob("*.h")) + sorted((self.sdk / "native").rglob("*.h"))
        if self.target != "web":
            headers += sorted((self.sdk / "portable/vk").glob("*.h"))
            include = self.vk
            if include:
                # Isolate the target-independent declarations from host stdlib headers.
                for name in ("vulkan", "vk_video"):
                    if (include / name).is_dir():
                        (work / name).symlink_to(include / name, target_is_directory=True)
                self.common += ["-DTENON_COMPUTE=1", "-isystem", "."]
                headers += [include / "vulkan/vulkan_core.h", include / "vulkan/vk_platform.h"]
                headers += sorted((include / "vk_video").glob("*.h"))
            else:
                print("Tenon  Vulkan headers unavailable, exporting CPU ray tracing only")
        signature = hashlib.sha256(repr((self.cc, self.common, output([self.cc[0], "--version"]))).encode())
        cpp = codec.compiler(self.abi, self.cc, self.common, tool)
        signature.update(repr((cpp, output([cpp[0], "--version"]))).encode())
        for header in headers:
            signature.update(header.read_bytes())
        checked_directory(self.cache.parent.parent, self.cache.name)

        def compile_one(source):
            key = signature.copy()
            key.update(source.read_bytes())
            obj = self.cache / (source.stem + "-" + key.hexdigest()[:24] + ".o")
            if obj.is_file() and not obj.is_symlink() and os.environ.get("TENON_NO_CACHE") != "1":
                return obj
            temp = work / obj.name
            flags = cpp if source.suffix == ".cpp" else self.cc + self.common
            check(flags + ["-c", source, "-o", temp], work)
            if os.environ.get("TENON_NO_CACHE") == "1":
                return temp
            temp.replace(obj)
            return obj
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as pool:
            return list(pool.map(compile_one, sources))

    def link(self, work, out, objects, symbols):
        net = network(self, work, objects, symbols, check)
        check(self.cc + self.common + ["-c", "index.c", "-o", "index.o"], work)
        check(self.cc + ["-c", "assets.s", "-o", "assets.o"], work)
        inputs = ["game.o", "index.o", "assets.o", *objects]
        if self.target == "web":
            wasm.link(self, work, out, inputs, check, output)
        elif self.target == "windows":
            check(self.cc + ["-static", "-s", "-Wl,--gc-sections", "-Wl,--stack,16777216", "-Wl,--no-insert-timestamp",
                             *inputs, *net, "-lgdi32", "-luser32", "-lwinmm", "-lxinput9_1_0", "-limm32",
                             "-o", out / "game.exe"], work)
        else:
            check(self.cc + ["-s", "-Wl,--gc-sections", *inputs,
                             self.lib / "libtenon_sdl_player.a", self.lib / "libSDL3.a",
                             *net, "-lm", "-ldl", "-pthread", "-o", out / "game"], work)
            if self.abi == "linux-arm64":
                arm64.validate(out / "game")
