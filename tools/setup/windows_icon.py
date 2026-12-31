"""Compile the repository's Tenon SVG as an application icon and attach file version metadata."""
from ctypes import CDLL, c_char_p, c_double, c_int, c_void_p
from pathlib import Path
import struct
import subprocess


def png(path, size, dest):
    """Rasterize the brand vector with librsvg at an exact shell icon size."""
    svg, cairo = CDLL("librsvg-2.so.2"), CDLL("libcairo.so.2")
    svg.rsvg_handle_new_from_file.argtypes = [c_char_p, c_void_p]
    svg.rsvg_handle_new_from_file.restype = c_void_p
    handle = svg.rsvg_handle_new_from_file(bytes(path), None)
    if not handle:
        raise ValueError("Cannot open the Tenon logo")
    cairo.cairo_image_surface_create.argtypes = [c_int, c_int, c_int]
    cairo.cairo_image_surface_create.restype = c_void_p
    surface = cairo.cairo_image_surface_create(0, size, size)
    cairo.cairo_create.argtypes = [c_void_p]
    cairo.cairo_create.restype = c_void_p
    ctx = cairo.cairo_create(surface)
    cairo.cairo_scale.argtypes = [c_void_p, c_double, c_double]
    cairo.cairo_scale(ctx, size / 32, size / 32)
    svg.rsvg_handle_render_cairo.argtypes = [c_void_p, c_void_p]
    cairo.cairo_surface_write_to_png.argtypes = [c_void_p, c_char_p]
    try:
        if not svg.rsvg_handle_render_cairo(handle, ctx) or cairo.cairo_surface_write_to_png(surface, bytes(dest)):
            raise ValueError("Cannot render the Tenon logo")
        return dest.read_bytes()
    finally:
        cairo.cairo_destroy(c_void_p(ctx))
        cairo.cairo_surface_destroy(c_void_p(surface))
        CDLL("libgobject-2.0.so.0").g_object_unref(c_void_p(handle))


def resource(directory: Path, logo: Path, version: str, *, description="Tenon Engine Setup"):
    sizes = (16, 24, 32, 48, 64, 128, 256)
    images = [png(logo, size, directory / "tenon.png") for size in sizes]
    offset = 6 + 16 * len(images)
    with (directory / "tenon.ico").open("wb") as out:
        out.write(struct.pack("<HHH", 0, 1, len(images)))
        for size, data in zip(sizes, images):
            out.write(struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset))
            offset += len(data)
        out.write(b"".join(images))
    numbers = version.replace(".", ",") + ",0"
    source = f'''1 ICON "tenon.ico"
1 VERSIONINFO
FILEVERSION {numbers}
PRODUCTVERSION {numbers}
FILEOS 0x40004
FILETYPE 1
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904B0"
    BEGIN
      VALUE "FileDescription", "{description}"
      VALUE "ProductName", "Tenon Engine"
      VALUE "ProductVersion", "{version}"
      VALUE "FileVersion", "{version}"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x409, 1200
  END
END
'''
    (directory / "tenon.rc").write_text(source)
    subprocess.run(["x86_64-w64-mingw32-windres", "-O", "coff", "tenon.rc", "icon_windows_amd64.syso"],
                   cwd=directory, check=True)
