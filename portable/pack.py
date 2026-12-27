"""Build a relocatable resource table for the portable player."""
from pathlib import Path
import shutil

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
    if "tenon_audio_load" in symbols:
        includes.extend(["game/audio/*.wav","game/audio/*.ogg"])
    if "tenon_gltf_open" in symbols:
        includes.append("library/**/*.glb")
    if "bid_fs_read" in symbols:
        includes.extend(["levels/*.tnm", "timelines/*.json"])
    for pattern in includes:
        for item in sorted(samples.glob(pattern)):
            yield item.relative_to(sdk), item


def pack(work, target, sdk, project, symbols):
    # Compiler receives a fixed relative .incbin directive. User-supplied
    # filenames enter the C table only as UTF-8 byte escapes.
    index = ['#include "resources.h"', 'const PortAsset port_index[] = {']
    fonts = False
    with (work / "assets.bin").open("wb") as data:
        for name, path in selections(sdk, project, symbols):
            fonts |= name.parts[0] == "samples" and name.suffix == ".ttf"
            name = name.as_posix()
            if "\\" in name or len(name.encode()) > 4095:
                raise ValueError(f"Invalid asset name {name}")
            data.write(b"\0" * (-data.tell() % 16))
            start = data.tell()
            if start + path.stat().st_size >= 2**31-32:
                raise ValueError("Resource pack exceeds the portable 2 GiB address range")
            with path.open("rb") as src:
                shutil.copyfileobj(src, data)
            size = data.tell() - start
            data.write(b"\0")
            key = "".join(f"\\x{b:02x}" for b in name.encode())
            index.append(f'    {{"{key}", {start}, {size}}},')
        data.write(b"\0")
        length = data.tell()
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


def notices(sdk, runtime, includes, out, fonts, target, sdl):
    files = {"Tenon.txt": [sdk / "LICENSE", sdk / "licenses/Tenon/LICENSE"],
             "BID.txt": [runtime / "LICENSE", runtime.parent / "LICENSE", sdk / "licenses/bid/LICENSE"],
             "stb.txt": [sdk / "licenses/stb/LICENSE", includes[0] / "LICENSE"],
             "cgltf.txt": [sdk / "licenses/cgltf/LICENSE", includes[1] / "LICENSE"]}
    if fonts:
        files["Apache-2.0.txt"] = [sdk / "samples/game/fonts/Apache-2.0"]
        for item in (sdk / "samples/game/fonts").glob("*-LICENSE"):
            files[item.name + ".txt"] = [item]
    if target == "web":
        files["WASI.txt"] = [Path("/usr/share/doc/wasi-libc/copyright")]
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


def shaders(work, sdk):
    import json
    directory = sdk / "portable/shaders"
    common = (directory / "common.glsl").read_text()
    sources = ["screen.vert", "sky.frag", "shadow.vert", "shadow.frag",
               "world.vert", "world.frag", "overlay.frag", "compose.frag", "finish.frag",
               "puff.vert", "puff.frag"]
    with (work / "index.c").open("a") as stream:
        stream.write('#include "gpu.h"\nconst char* const port_shaders[] = {\n')
        for name in sources:
            code = common
            if name in ("world.frag", "sky.frag", "compose.frag"):
                code += (directory / "dome.glsl").read_text()
            if name in ("world.frag", "shadow.frag"):
                code += (directory / "material.glsl").read_text()
            if name in ("world.frag", "compose.frag", "puff.frag", "finish.frag"):
                code += (directory / "depth.glsl").read_text()
            if name == "finish.frag":
                code += (directory / "beams.glsl").read_text()
            if name == "compose.frag":
                code += (directory / "radiance.glsl").read_text()
            if name == "world.frag":
                code += (sdk / "shaders/irradiance.glsl").read_text()
                code += (directory / "reflection.glsl").read_text()
                code += (directory / "water.glsl").read_text()
            code += (directory / name).read_text()
            stream.write(json.dumps(code) + ",\n")
        stream.write("};\n")
