// Exercise the exact-size typed views made for WebGL, including the final
// partial row. Allocations are virtual and the stub does not copy data.
import {strict as assert} from 'node:assert';
import {readFile} from 'node:fs/promises';
const code = await readFile(new URL('../../portable/web/atlas.js', import.meta.url));
const {uploadAtlas} = await import('data:text/javascript;base64,'+code.toString('base64'));

function upload(limit, size, expected, error=0) {
    const heap = new ArrayBuffer(size*4+12);
    let written = 0;
    const gl = {
        NO_ERROR: 0,
        getError: () => error,
        getParameter: () => limit,
        activeTexture() {},
        texImage2D(t, level, format, width, height) {
            assert.equal(width, expected);
            assert.ok(width<=limit && height<=limit);
            assert.equal(height, Math.ceil(size / expected));
        },
        texSubImage2D(t, level, x, y, w, h, format, type, data) {
            assert.equal(y*expected, written);
            assert.equal(x, 0);
            assert.equal(data.buffer, heap);
            assert.equal(data.byteOffset, 12+written*4);
            assert.equal(data.byteLength, w*h*4);
            written += w*h;
        }
    };
    const ok = uploadAtlas(gl, heap, 12, size);
    assert.equal(ok, Boolean(expected && !error));
    assert.equal(written, ok ? size : 0);
}
upload(4096, 1, 2048);
upload(4096, 4097, 2048);
upload(8192, 2048*8192, 2048);
upload(8192, 2048*8192+1, 4096);
upload(8192, 33554432, 4096);
upload(4096, 4096*4096+1, 0);
upload(8192, 4096, 2048, 1285);
