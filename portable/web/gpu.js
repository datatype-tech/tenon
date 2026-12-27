import {pipeline} from './compute.js';
// WebGPU compute only. A work item launches camera rays through the BVH.
// A second compute pass reconstructs the image and a copy presents it.
export function graphics(memory, canvas, choice, monitor, fail) {
    let device, trace, submitted = 0, forced = false, pending = 0, software = false;
    let active, failed = false;
    let world = document.getElementById('world');
    const fallback = message => {
        if (failed) return;
        failed = true;
        trace = null;
        device?.destroy?.();
        if (forced) {
            fail(new Error(message));
            return;
        }
        delete canvas.dataset.adapter;
        canvas.dataset.completed = submitted;
        canvas.dataset.renderer = 'wasm-rt';
        if (active) active();
        if (message) {
            canvas.dataset.gpuMessage = message;
            console.warn('Tenon WebGPU:', message);
        }
        // A WebGPU canvas cannot acquire a 2D context after device loss.
        const old = document.getElementById('world');
        const fresh = old.cloneNode(false);
        fresh.hidden = true;
        old.replaceWith(fresh);
        world = fresh;
    };
    const api = {
        graphics() { return trace ? 1 : 0; },
        geometry(ptr) {
            if (!trace) return 0;
            try {
                const done = trace(memory().buffer, ptr);
                pending++;
                const serial = ++submitted;
                canvas.dataset.submitted = serial;
                done.then(() => {
                    if (trace) canvas.dataset.completed = Math.max(serial,+canvas.dataset.completed||0);
                }).catch(e => fallback(e.message)).finally(()=>pending--);
                canvas.dataset.renderer = 'webgpu';
                world.hidden = false;
                return 1;
            } catch (error) {
                if (forced) throw error;
                fallback(error.message);
                return 0;
            }
        },
        rays(ptr, w, h, samples) {
            if (world.width !== w || world.height !== h) { world.width = w; world.height = h; }
            const data = new Uint8ClampedArray(memory().buffer, ptr, w*h*4);
            world.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
            world.hidden = false;
            canvas.dataset.rays = samples;
        }
    };
    async function prepare(wasm, refresh) {
        active = refresh;
        canvas.dataset.renderer = 'wasm-rt';
        if (choice === 'software' || choice === 'wasm') return;
        forced = choice === 'gpu' || choice === 'webgpu';
        if (choice !== 'auto' && !forced) throw new Error('Invalid renderer');
        try {
            if (!navigator.gpu) throw new Error(isSecureContext ? 'WebGPU unavailable' : 'WebGPU requires HTTPS');
            const adapter = await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
            if (!adapter) throw new Error('WebGPU adapter unavailable');
            software = !!adapter.info?.isFallbackAdapter;
            const features = adapter.features?.has('timestamp-query') ? ['timestamp-query'] : [];
            device = await adapter.requestDevice({requiredFeatures:features});
            device.lost.then(info => fallback('Device lost: ' + info.message));
            device.addEventListener('uncapturederror', e => {
                e.preventDefault();
                fallback(e.error.message);
            });
            const data = new Uint8Array(memory().buffer, wasm.tenon_shader());
            const code = new TextDecoder().decode(data.subarray(0, data.indexOf(0)));
            const target = world.cloneNode(false);
            const compute = await pipeline(device,target,code,software,canvas,monitor);
            if (failed) return;
            trace = compute;
            canvas.dataset.renderer = 'webgpu';
            canvas.dataset.adapter = software ? 'fallback' : 'device';
            const old = world;
            world = target;
            const launch = trace;
            trace = (...args) => {
                const ready = launch(...args);
                ready.then(() => {
                    if (trace) old.replaceWith(target);
                }).catch(()=>{});
                trace = launch;
                return ready;
            };
            refresh();
        } catch (error) {
            if (forced) {
                failed = true;
                device?.destroy?.();
                throw error;
            }
            fallback(error.message);
        }
    }
    function rays(width, limit) {
        if (limit) return width;
        if (!trace) return Math.min(width,192);
        if (software) return Math.min(width,320);
        return Math.min(width,matchMedia('(pointer: coarse)').matches ? 960 : 1280);
    }
    function report(engine) {
        if (trace) return;
        const data = engine.tenon_refinement();
        const film = Math.min(canvas.width, Math.max(+canvas.dataset.rays,Math.min(2560,+canvas.dataset.rays*4)));
        Object.assign(canvas.dataset,{film,rows:Math.max(1,Math.round(canvas.height*film/canvas.width)),
            passes:data&255,coverage:(data>>8)&255,cached:data>>16});
    }
    return {api, prepare, rays, report, busy:drain=>!!trace && pending>=(drain?1:2)};
}
