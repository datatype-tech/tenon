"""Optional WebP cover variants for the public site. The downloadable library keeps the original PNGs."""
from hashlib import sha256
from html import escape
from pathlib import Path
import re
import struct
import subprocess


def dimensions(source):
    """Inspect only the PNG header. Let FFmpeg decode the complete image."""
    with source.open("rb") as stream:
        header = stream.read(24)
    if len(header) != 24 or header[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR":
        raise ValueError(f"Missing PNG header in {source}")
    width, height = struct.unpack(">II", header[16:])
    if not 16 <= width <= 8192 or width * 9 != height * 16:
        raise ValueError(f"Expected a 16:9 cover in {source}")
    return width


def encode(tool, source, size, native):
    """Encode at one resolution, avoiding an extra resize at native width."""
    resize = ["-vf", f"scale={size}:-2:flags=lanczos"] if size < native else []
    result = subprocess.run([tool, "-nostdin", "-v", "error", "-threads", "1", "-i", source,
                             *resize, "-frames:v", "1", "-c:v", "libwebp", "-compression_level", "5",
                             "-quality", "95", "-threads", "1", "-f", "webp", "pipe:1"],
                            stdout=subprocess.PIPE, check=True, timeout=75)
    data = result.stdout
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP" or int.from_bytes(data[4:8], "little") + 8 != len(data):
        raise ValueError(f"Invalid WebP output for {source}")
    return data


def variants(tool, site, names):
    """Keep URLs tied to encoded bytes so an old language page and a new page can share the cache."""
    if not tool:
        return {}
    ffmpeg = Path(tool).resolve(strict=True)
    folder = site / "covers"
    folder.mkdir()
    result = {}
    for name in names:
        if not re.fullmatch(r"Tenon-[A-Za-z0-9-]+\.png", name):
            raise ValueError(f"Invalid cover name {name}")
        source = site / name
        native = dimensions(source)
        choices = []
        for size in sorted({min(512, native), min(960, native), native}):
            data = encode(ffmpeg, source, size, native)
            path = folder / (sha256(data).hexdigest() + ".webp")
            if path.exists():
                if path.is_symlink() or path.read_bytes() != data:
                    raise ValueError(f"Unexpected content at {path}")
            else:
                with path.open("xb") as output:
                    output.write(data)
            choices.append(f"/covers/{path.name} {size}w")
        result[name] = ", ".join(choices)
    return result


def image(name, sources=None, *, hero=False, sizes="", offline=False):
    """Keep the PNG in the img element for offline readers and browsers without WebP."""
    path = ("assets/" if offline else "/") + escape(name)
    dimensions = 'width="1280" height="720" fetchpriority="high"' if hero else 'loading="lazy" width="960" height="540"'
    fallback = f'<img {dimensions} src="{path}" alt="">'
    if offline or not sources:
        return fallback
    srcset = escape(sources[name])
    return f'<picture><source type="image/webp" sizes="{sizes}" srcset="{srcset}">{fallback}</picture>'
