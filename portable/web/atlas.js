// The packed offset is independent of the physical row width. A 32 Mi-texel
// atlas fits on devices capped at 8192 by widening rows to 4096 texels.
export function uploadAtlas(gl, memory, pointer, size) {
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const width = size > 2048 * limit ? 4096 : 2048;
    const rows = Math.ceil(size / width);
    if (width > limit || rows > limit) return false;
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (gl.getError() !== gl.NO_ERROR) return false;
    // A typed view is sufficient. Avoid a second full atlas allocation
    // and a read beyond the last allocation in WebAssembly memory.
    const full = size - size % width;
    if (full) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, full / width, gl.RGBA, gl.UNSIGNED_BYTE,
            new Uint8Array(memory, pointer, full * 4));
    }
    if (full < size) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, full / width, size - full, 1, gl.RGBA, gl.UNSIGNED_BYTE,
            new Uint8Array(memory, pointer + full * 4, (size - full) * 4));
    }
    return gl.getError() === gl.NO_ERROR;
}
