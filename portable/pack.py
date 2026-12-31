"""Build a relocatable resource table for the portable player."""
from pathlib import Path
import shutil

import chunks
from resources import requested


def files_at(root):
    if root.is_symlink() or (root.exists() and not root.is_dir()):
        raise ValueError(f"Expected local asset directory {root}")
    for item in sorted(root.rglob("*")):
        if item.is_symlink() or not (item.is_file() or item.is_dir()):
            raise ValueError(f"Cannot embed a link or special file in assets: {item}")
        if item.is_file():
            yield item


def selections(sdk, project, symbols):
    for item in files_at(project / "assets"):
        yield item.relative_to(project), item
    shared = requested(sdk, project)
    if shared is not None:
        for item in shared:
            yield item.relative_to(sdk), item
        return
    samples = sdk / "samples"
    includes = []
    if "tenon_screen_font" in symbols:
        includes.append("game/fonts/*.ttf")
    if "tenon_audio_load" in symbols or "tenon_audio_stream" in symbols:
        includes.extend(["game/audio/*.wav","game/audio/*.ogg"])
    if "tenon_gltf_open" in symbols:
        includes.append("library/**/*.glb")
    if "bid_fs_read" in symbols:
        includes.extend(["levels/*.tnm", "levels/*.material.json", "levels/*.tnav", "library/effects/*.tnfx",
                         "library/landscape/*.terrain.json", "timelines/*.json", "timelines/*.tnam"])
    for pattern in includes:
        for item in sorted(samples.glob(pattern)):
            yield item.relative_to(sdk), item


def assets(target, sdk, project, symbols):
    yield from selections(sdk, project, symbols)
    if target != "web":
        for name in ("Latin.ttf", "Han.ttf"):
            yield Path("tenon/panel") / name, sdk / "portable/panel" / name


def scene_assets(project, work, level, walk=None):
    marker = work / "editor.scene"
    marker.write_text(level, encoding="utf-8")
    yield Path(marker.name), marker
    if walk is not None:
        marker = work / "editor.walk"
        marker.write_text(walk, encoding="utf-8")
        yield Path(marker.name), marker
    for item in files_at(project / "assets"):
        yield item.relative_to(project), item


def pack(work, target, sdk, project, symbols, level=None, walk=None, slots=None):
    # Compiler receives a fixed relative .incbin directive. User-supplied
    # filenames enter the C table only as UTF-8 byte escapes.
    index = ['#include "resources.h"', 'const PortAsset port_index[] = {']
    files = scene_assets(project, work, level, walk) if level else assets(target, sdk, project, symbols)
    streamed = set() if level else chunks.requested(project)
    fonts = False
    with (work / "assets.bin").open("wb") as data:
        for name, path in files:
            fonts |= name.parts[0] == "samples" and name.suffix == ".ttf"
            name = name.as_posix()
            if "\\" in name or len(name.encode()) > 4095:
                raise ValueError(f"Invalid asset name {name}")
            data.write(b"\0" * (-data.tell() % 16))
            start = data.tell()
            if path.stat().st_size >= 2**31 or (name not in streamed and start + path.stat().st_size >= 2**31-32):
                raise ValueError("Resource pack exceeds the portable 2 GiB address range")
            deferred = name in streamed and path.suffix.lower() not in (".tvg", ".tvt")
            with path.open("rb") as src:
                if name in streamed:
                    if deferred:
                        import regions
                        regions.encode(work, src, data)
                    elif path.suffix.lower() == ".tvt":
                        import texblocks
                        texblocks.encode(work, src, data)
                    else:
                        chunks.encode(work, src, data)
                    streamed.remove(name)
                else:
                    shutil.copyfileobj(src, data)
            if data.tell() >= 2**31-32:
                raise ValueError("Resource pack exceeds the portable 2 GiB address range")
            size = data.tell() - start
            if slots is not None:
                slots.append((start, size))
            if deferred:
                size = -size  # A descriptor length must never be mistaken for actual file data.
            data.write(b"\0")
            key = "".join(f"\\x{b:02x}" for b in name.encode())
            index.append(f'    {{"{key}", {start}, {size}}},')
        data.write(b"\0")
        length = data.tell()
    if streamed:
        raise ValueError(f"Missing streaming asset: {min(streamed)}")
    index.extend(["    {0,0,0}", "};", ""])
    (work / "index.c").write_text("\n".join(index))
    sections = {"web": '.section .rodata.port_data,"",@',
                "windows": '.section .rdata,"dr"', "linux": '.section .rodata'}
    lines = [sections[target], ".globl port_data", ".p2align 4"]
    if target != "windows":
        lines.append(".type port_data,@object")
    lines.extend(["port_data:", '.incbin "assets.bin"'])
    if target != "windows":
        lines.append(f".size port_data,{length}")
    if target == "linux":
        lines.append('.section .note.GNU-stack,"",@progbits')
    (work / "assets.s").write_text("\n".join(lines) + "\n")
    print(f"Tenon  {target}  {len(index)-5} resources  {length:,} bytes", flush=True)
    return fonts


def notices(sdk, runtime, includes, out, fonts, target, sdl, vk):
    files = {"Tenon.txt": [sdk / "LICENSE", sdk / "licenses/Tenon/LICENSE"],
             "BID.txt": [runtime / "LICENSE", runtime.parent / "LICENSE", sdk / "licenses/bid/LICENSE"],
             "stb.txt": [sdk / "licenses/stb/LICENSE", includes[0] / "LICENSE"],
             "cgltf.txt": [sdk / "licenses/cgltf/LICENSE", includes[1] / "LICENSE"],
             "meshoptimizer.txt": [sdk / "licenses/meshoptimizer/LICENSE.md", includes[2].parent / "LICENSE.md"]}
    if target != "web":
        files["Panel.txt"] = [sdk / "portable/panel/Panel.txt"]
    if fonts or target != "web":
        files["Apache-2.0.txt"] = [sdk / "samples/game/fonts/Apache-2.0"]
        for item in (sdk / "samples/game/fonts").glob("*-LICENSE"):
            files[item.name + ".txt"] = [item]
    if target == "web":
        files["WASI.txt"] = [Path("/usr/share/doc/wasi-libc/copyright")]
    if target != "web" and vk:
        roots = [sdk / "licenses/Vulkan-Headers", vk.parent]
        license_file = next((d / "LICENSE.md" for d in roots if (d / "LICENSE.md").is_file()), None)
        if license_file:
            files["Vulkan-Headers.txt"] = [license_file]
            files.setdefault("Apache-2.0.txt", [license_file.parent / "LICENSES/Apache-2.0.txt"])
        elif vk == Path("/usr/include") and Path("/usr/share/doc/libvulkan-dev/copyright").is_file():
            files["Vulkan-Headers.txt"] = [Path("/usr/share/doc/libvulkan-dev/copyright")]
    if target == "linux":
        files["SDL3.txt"] = [p / "LICENSE.txt" for p in [sdk / "licenses/SDL3", *sdl, sdk / "build/_deps/sdl-src"]]
    if target == "windows":
        files["MinGW.txt"] = [Path("/usr/share/doc/mingw-w64-x86-64-dev/copyright")]
    dest = out / "licenses"
    dest.mkdir()
    for name, sources in files.items():
        source = next((s for s in sources if s.is_file()), None)
        if source:
            shutil.copyfile(source, dest / name)
        elif name not in ("WASI.txt", "MinGW.txt"):
            raise ValueError(f"Missing {name} license in the SDK")


def shaders(work, sdk, target):
    import json
    directory = sdk / "portable/compute"
    source = "\n".join(p.read_text() for p in sorted(directory.glob("*.wgsl")))
    with (work / "index.c").open("a") as stream:
        stream.write('#include "gpu.h"\n')
        if target == "web":
            stream.write('const char port_kernel[] = ' + json.dumps(source) + ';\n')
            return
        binary_shader(stream, directory / "player.spv", source, "port_kernel", "port_kernel_bytes")
        live = sdk / "portable/reconstruction"
        parts = [p.read_text() for p in sorted(directory.glob("*.wgsl")) if p.name < "72"]
        parts.append((live / "live.wgsl").read_text())
        binary_shader(stream, live / "live.spv", "\n".join(parts), "port_neural_kernel", "port_neural_bytes")


def binary_shader(stream, path, source, array, size):
    """Reject mismatched WGSL or stale binary artifacts before invoking the compiler."""
    import hashlib
    import struct
    binary = path.read_bytes()
    hashes = path.with_suffix(".spv.sha256").read_text().split()
    if [hashlib.sha256(b).hexdigest() for b in (source.encode(), binary)] != hashes:
        raise ValueError("Compute shader is stale. Run node tools/compile-player.mjs")
    words = (str(v[0]) + "u" for v in struct.iter_unpack("<I", binary))
    stream.write("const uint32_t " + array + "[] = {" + ",".join(words) + "};\n")
    stream.write(f"const uint32_t {size} = sizeof({array});\n")
