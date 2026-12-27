export function translucent(gl, params, count, scene) {
    if (!params[54]) return;
    scene(params, 3);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawElements(gl.TRIANGLES, params[54], gl.UNSIGNED_INT, count * 4);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
}

// Keep opaque geometry apart from the water that reads its color and depth.
// Bind a complete dummy texture while the two attachments are being written.
export function layers(gl, texture, dummy, finish, particles) {
    function layer(index) {
        const targets = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, targets);
        const color = texture(index);
        for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
            gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
        const depth = texture(index+1);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
            throw new Error('Cannot prepare scene buffers');
        return {targets,color,depth};
    }
    const {targets,color,depth} = layer(4);
    const filtered = finish ? layer(7) : null;
    function bind(c, d) {
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, c);
        gl.activeTexture(gl.TEXTURE5);
        gl.bindTexture(gl.TEXTURE_2D, d);
    }
    return (params, count, scene, compose) => {
        bind(dummy, dummy);
        gl.enable(gl.DEPTH_TEST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, targets);
        gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
        scene(params, 1);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, filtered?.targets || null);
        bind(color, depth);
        gl.depthFunc(gl.ALWAYS);
        compose(params);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.depthFunc(gl.LESS);
        if (params[49]) {
            scene(params, 2);
            gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
        }
        translucent(gl, params, count, scene);
        particles(params);
        if (filtered) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.disable(gl.DEPTH_TEST);
            finish(params);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
    };
}
