// Each signed run length is in indices, not triangles. A positive run
// uses the full material shader, a negative run uses the plain shader.
// Only the shadow pass covers the complete list. Other passes clip it
// to either opaque or back-to-front translucent faces without sorting.
export function batches(gl, memory, ptr, params, materialsFor) {
    const n = params[55];
    const offset = ptr + 32 + params.byteLength + 512 * 72 * 4;
    const runs = n ? new Int32Array(memory, offset, n) : null;
    const full = materialsFor(params[51]);
    const plain = n ? materialsFor(0) : full;
    function submit(pair, phase, begin, end) {
        if (phase === -1) pair[0](params);
        else pair[1](params,phase);
        gl.drawElements(gl.TRIANGLES, end - begin, gl.UNSIGNED_INT, begin * 4);
    }
    return (phase, first, count) => {
        if (!count) return;
        const end = first + count;
        if (!runs) return submit(full, phase, first, end);
        let cursor = 0;
        for (const length of runs) {
            const next = cursor + Math.abs(length);
            if (next > first)
                submit(length > 0 ? full : plain, phase, Math.max(cursor,first), Math.min(end,next));
            if (next >= end) break;
            cursor = next;
        }
    };
}
