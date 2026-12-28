"""Compile and link small probes without writing to the game or the SDK."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

import codec
from toolchain import Compiler, tool


def call(*args):
    p = subprocess.run(args, text=True, capture_output=True, timeout=45)
    if p.returncode:
        raise ValueError(f"{Path(args[0]).name} failed\n{(p.stderr or p.stdout).strip()[-1100:]}")
    return p.stdout.strip()


def require(*files):
    for file in files:
        if not file.is_file():
            raise ValueError(f"Missing file {file}")


def link(root, args, target):
    if target == "video":
        encoder = tool("TENON_FFMPEG", "ffmpeg")
        version = call(encoder, "-version").splitlines()[0]
        for ext, video, audio in [("mp4", "libx264", "aac"), ("webm", "libvpx-vp9", "libopus")]:
            out = root / ("probe." + ext)
            call(encoder, "-v", "error", "-f", "lavfi", "-i", "color=s=32x32:d=0.1",
                 "-f", "lavfi", "-i", "anullsrc=r=48000:d=0.1", "-c:v", video, "-c:a", audio, out)
            require(out)
        return version, "MP4 (H.264/AAC), WebM (VP9/Opus)"
    sdk = Path(__file__).resolve().parent.parent
    bid = tool("BID", args.bid)
    cmake = tool("CMAKE", "cmake")
    version = call(cmake, "--version").splitlines()[0].split()[-1]
    if tuple(map(int, version.split(".")[:2])) < (3, 28):
        raise ValueError("CMake 3.28 or later is required for packaging")
    compiler = call(bid, "--version")
    src = root / "probe.bid"
    dst = root / "probe"
    if target == "linux":
        require(args.library)
        src.write_text("var main() => 0;\n")
        call(bid, "build", src, "--link", args.library, "-o", dst)
        call(dst)
        return compiler, "ELF x86-64"
    kind = "linux" if target == "linux-live" else target
    cc = Compiler(sdk, root, args.engine_build, kind, bid)
    src.write_text("export var tenon_probe() => 60;\n")
    obj = root / "bid.o"
    call(bid, "obj", src, "--target", cc.abi, "--shared", "--num64", "-o", obj)
    if "tenon_probe" not in call(cc.nm, obj):
        raise ValueError("Bid did not export tenon_probe")
    require(*(cc.runtime / f for f in ("runtime.h", "core.c", "text.c", "collections.c", "math.c")),
            *(cc.includes[0] / f for f in ("stb_image_write.h", "stb_truetype.h", "stb_vorbis.c")))
    command = codec.compiler(cc.abi, cc.cc, cc.common, tool)
    call(*command, "-c", cc.includes[2] / "indexcodec.cpp", "-o", root / "meshopt.o")
    host = root / "probe.c"
    host.write_text("#include <stdlib.h>\n#include <stdint.h>\n"
                    "extern int64_t tenon_probe(void);\n"
                    "int main(void){return tenon_probe()!=60;}\n")
    flags = ["-O2", "-ffunction-sections", "-fdata-sections"]
    if target == "web":
        wasm = cc.sysroot / "lib/wasm32-wasi"
        rt = Path(call(cc.cc[0], "--print-resource-dir")) / "lib/wasi/libclang_rt.builtins-wasm32.a"
        require(wasm / "libc.a", wasm / "libm.a", rt)
        call(*cc.cc, *flags, "-c", host, "-o", root / "c.o")
        call(cc.ld, "--fatal-warnings", "--no-entry", "--export=__main_void",
             root / "c.o", obj, wasm / "libc.a", rt, "-o", root / "sync.wasm")
        call(cc.opt, root / "sync.wasm", "--enable-bulk-memory", "--enable-sign-ext",
             "--enable-mutable-globals", "--asyncify", "-O2", "-o", dst)
        if dst.read_bytes()[:4] != b"\0asm":
            raise ValueError("Expected WebAssembly")
        return compiler, "wasm32-wasi + Asyncify + WebGPU / CPU RT"
    renderer = " + CPU RT"
    if cc.vk:
        require(cc.vk / "vulkan/vk_platform.h")
        # Test MinGW compatibility without injecting the system libc headers.
        for name in ("vulkan", "vk_video"):
            if (cc.vk / name).is_dir():
                (root / name).symlink_to(cc.vk / name, target_is_directory=True)
        host.write_text('#include <vulkan/vulkan_core.h>\n' + host.read_text())
        flags.extend(["-isystem", root])
        renderer = " + Vulkan / CPU RT"
    if target == "windows":
        exe = dst.with_suffix(".exe")
        call(*cc.cc, *flags, "-static", host, obj, "-limm32", "-lgdi32", "-luser32",
             "-lwinmm", "-lxinput9_1_0", "-o", exe)
        if exe.read_bytes()[:2] != b"MZ":
            raise ValueError("Expected a Windows executable")
        return compiler, "PE x86-64" + renderer
    libs = [cc.lib / s for s in ("libtenon_sdl_player.a", "libSDL3.a")]
    require(*libs)
    call(*cc.cc, *flags, host, obj, *libs, "-ldl", "-lm", "-pthread", "-o", dst)
    if target == "linux-arm64":
        import arm64
        arm64.validate(dst)
        try:
            launcher = arm64.launcher()
        except ValueError:
            return compiler, "ELF AArch64 + SDL3" + renderer + " (link only)"
        call(*launcher, dst)
        return compiler, "ELF AArch64 + SDL3" + renderer + (" (QEMU)" if launcher else "")
    call(dst)
    return compiler, "ELF x86-64 + SDL3" + renderer


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--engine-build", type=Path, required=True)
    p.add_argument("--library", type=Path, required=True)
    p.add_argument("--target", required=True)
    p.add_argument("--bid", default="bid")
    p.add_argument("--json", action="store_true")
    args = p.parse_args()
    platforms = ("linux", "linux-live", "windows", "web") if args.target == "all" else (args.target,)
    results = []
    for target in platforms:
        row = {"target": target, "ok": False}
        try:
            with tempfile.TemporaryDirectory(prefix="tenon-doctor-") as tmp:
                row["compiler"], row["format"] = link(Path(tmp), args, target)
                row["ok"] = True
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            row["error"] = str(error)
        results.append(row)
        if not args.json:
            summary = row.get("error") or f"{row['format']}   {row['compiler']}"
            print(f"{'OK' if row['ok'] else 'FAIL':4}  {target:11}  {summary}", flush=True)
    ready = all(row["ok"] for row in results)
    if args.json:
        print(json.dumps({"ok": ready, "targets": results}, ensure_ascii=False))
    return 0 if ready else 1


if __name__ == "__main__":
    raise SystemExit(main())
