// Thin WebGL host for the same meshes and shaders as both desktop players.
import {layers, translucent} from './layers.js';
import {uploadAtlas} from './atlas.js';

export function graphics(memory, canvas, choice) {
    const world = document.querySelector('#world');
    let draw;
    return {
        graphics(sources, quality) {
            canvas.dataset.renderer = 'software';
            if (choice === 'software') return 0;
            if (!['auto', 'gpu'].includes(choice)) throw new Error('Invalid renderer');
            world.width = canvas.width;
            world.height = canvas.height;
            const gl = world.getContext('webgl2', {alpha:false, antialias:true, powerPreference:'high-performance'});
            if (!gl) {
                if (choice === 'gpu') throw new Error('WebGL 2 unavailable');
                return 0;
            }
            const decode = new TextDecoder();
            const programs = Array.from(new Uint32Array(memory().buffer, sources, 11), ptr => {
                const data = new Uint8Array(memory().buffer, ptr);
                return decode.decode(data.subarray(0, data.indexOf(0)));
            });
            const setup = () => { draw = pipeline(gl, programs, quality); };
            try { setup(); }
            catch (error) {
                if (choice === 'gpu') throw error;
                console.warn(error);
                return 0;
            }
            world.addEventListener('webglcontextlost', e => {
                e.preventDefault();
                world.hidden = true;
                canvas.dataset.renderer = 'software';
                draw = null;
            });
            world.addEventListener('webglcontextrestored', setup);
            return 1;
        },
        geometry(ptr) {
            if (!draw) return 0;
            if (draw(memory().buffer, ptr) === false) {
                if (choice === 'gpu') throw new Error('WebGL texture atlas exceeds device capacity');
                world.hidden = true;
                canvas.dataset.renderer = 'software';
                draw = null;
                return 0;
            }
            world.hidden = false;
            canvas.dataset.renderer = 'webgl2';
            return 1;
        }
    };
}

function pipeline(gl, code, quality) {
    gl.disable(gl.DITHER);
    function shader(kind, src, features) {
        const handle = gl.createShader(kind);
        gl.shaderSource(handle, '#version 300 es\n#define TENON_FEATURES ' + features + '\n' + code[src]);
        gl.compileShader(handle);
        if (!gl.getShaderParameter(handle, gl.COMPILE_STATUS))
            throw new Error(gl.getShaderInfoLog(handle));
        return handle;
    }
    function program(v, f, features=0) {
        const id = gl.createProgram();
        for (const s of [shader(gl.VERTEX_SHADER, v, features), shader(gl.FRAGMENT_SHADER, f, features)]) {
            gl.attachShader(id, s);
            gl.deleteShader(s);
        }
        gl.linkProgram(id);
        if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id));
        gl.useProgram(id);
        for (const [i, name] of ['paints','texels','shadowMap','overlay','sceneColor','sceneDepth','fluxMap','frameColor','frameDepth'].entries()) {
            const loc = gl.getUniformLocation(id, name);
            if (loc) gl.uniform1i(loc, i);
        }
        const loc = gl.getUniformLocation(id, 'f[0]');
        const phase = gl.getUniformLocation(id, 'phase');
        return (data, pass = 0) => {

            gl.useProgram(id);
            gl.uniform4fv(loc, data);
            if (phase) gl.uniform1i(phase, pass);
        };
    }
    function texture(unit) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        const id = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, id);
        for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
            gl.texParameteri(gl.TEXTURE_2D, key, gl.NEAREST);
        for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
            gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE);
        return id;
    }
    let puff;
    function particles(params) {
        if (!params[52]) return;
        puff ??= program(9, 10);
        puff(params);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, 0, 6 * params[52]);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
    }
    const sky = program(0, 1);
    // Reuse programs across level changes. Cap shader residency when many
    // combinations of maps appear in a game.
    const variants = new Map();
    function materialsFor(features) {
        if (!variants.has(features) && variants.size >= 4) features = 63;
        if (!variants.has(features))
            variants.set(features, [program(2, 3, features), program(4, 5, features)]);
        return variants.get(features);
    }
    materialsFor(0);
    const compose = quality && program(0, 7);
    const finish = quality>1 && program(0, 8);
    let composite;
    const buffer = gl.createBuffer(), indices = gl.createBuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    for (let i = 0; i < 4; ++i) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 48, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 48, 12);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 48, 24);
    gl.vertexAttribIPointer(3, 2, gl.INT, 48, 40);
    texture(0);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 18, 512);
    const atlasMap = texture(1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const shadow = texture(2);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 1024, 1024);
    const map = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, map);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadow, 0);
    if (finish) {
        const flux = texture(6);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1024, 1024);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, flux, 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    } else {
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, atlasMap);
        gl.drawBuffers([gl.NONE]);
    }
    gl.readBuffer(gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('Cannot prepare shadow map');
    let atlas = -1, texelCount = -1;
    return (memory, ptr) => {
        const [points, faces, vertices, count, materials, texels, size, id] = new Uint32Array(memory, ptr, 8);
        const params = new Float32Array(memory, ptr + 32, 176 * 4);
        const [depth, scene] = materialsFor(params[51]);
        gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(memory, points, vertices * 48), gl.STREAM_DRAW);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(memory, faces, count), gl.STREAM_DRAW);
        gl.activeTexture(gl.TEXTURE0);
        if (materials) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 18, materials, gl.RGBA, gl.FLOAT,
            new Float32Array(memory, ptr + 32 + params.byteLength, materials * 72));
        if (size && (atlas !== id || texelCount !== size)) {
            if (!uploadAtlas(gl, memory, texels, size)) return false;
            atlas = id;
            texelCount = size;
        }
        if (params[39]) {
            gl.enable(gl.DEPTH_TEST);
            gl.bindFramebuffer(gl.FRAMEBUFFER, map);
            gl.viewport(0,0,1024,1024);
            gl.clear(gl.DEPTH_BUFFER_BIT);
            depth(params);
            gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
        }
        gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
        const opaque = count - params[54];
        if (params[48]) {
            composite ??= layers(gl, texture, atlasMap, finish, particles);
            composite(params, opaque, scene, compose);
            return;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.disable(gl.DEPTH_TEST);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        sky(params);
        gl.drawArrays(gl.TRIANGLES,0,3);
        gl.enable(gl.DEPTH_TEST);
        scene(params);
        gl.drawElements(gl.TRIANGLES, opaque, gl.UNSIGNED_INT, 0);
        translucent(gl, params, opaque, scene);
        particles(params);
    };
}
