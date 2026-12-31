import {acquire,adaptive} from './adapter.js';
import {pixels} from './pixels.js';
import {pipeline} from './compute.js';
/** WebGPU compute only. A work item launches camera rays through the BVH.
 * Reconstruct missing samples, apply the display pass and present by copy. */
export function graphics(memory, canvas, choice, monitor, fail) {
    let usage = [0,0,0];
    let device, trace, engine, submitted = 0, forced = false, software = false;
    const pending = new Set();
    let closing = false;
    let active, policy, failed = false;
    let world = document.getElementById('world');
    /** Canvas event handlers outlive the game. Keep Wasm exports only while
     * feedback readbacks can still target a live atlas. */
    function releaseTrace() {
        const current = trace;
        trace = engine = null;
        current?.release?.();
    }
    const fallback = message => {
        if (failed || (closing && !pending.size)) return;
        failed = true;
        releaseTrace();
        device?.destroy?.();
        if (forced || closing) {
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
        /** A WebGPU canvas cannot acquire a 2D context after device loss. */
        const old = document.getElementById('world');
        const fresh = old.cloneNode(false);
        fresh.hidden = true;
        old.replaceWith(fresh);
        world = fresh;
    };
    const api = {
        storage(key) { return trace ? usage[key] : 0; },
        graphics() { return trace ? 1 : 0; },
        geometry(ptr) {
            if (!trace) return 0;
            try {
                const start = performance.now();
                const done = trace(memory().buffer, ptr, engine);
                const depth = pending.size + 1, old = policy, rays = +canvas.dataset.rays;
                const changing = +canvas.dataset.coverage===1 && !+canvas.dataset.cached;
                const serial = ++submitted;
                canvas.dataset.submitted = serial;
                const completion = done.then(() => {
                    if (!trace) return;
                    canvas.dataset.completed = Math.max(serial,+canvas.dataset.completed||0);
                    monitor?.settle?.(true);
                    if (!closing && old===policy && rays===+canvas.dataset.rays)
                        tune((performance.now()-start)/depth,changing);
                }).catch(e => fallback(e.message)).finally(()=>pending.delete(completion));
                pending.add(completion);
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
            pixels(world.getContext('2d'),memory().buffer,ptr,w,h);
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
            canvas.dataset.preparing = 'device';
            const acquired = await acquire(navigator.gpu, () => closing, {hardwareOnly:!forced});
            if (!acquired) return;
            if (!acquired.device) {
                canvas.dataset.adapterSkipped = 'software';
                return;
            }
            ({device, software} = acquired);
            if (acquired.retries) canvas.dataset.adapterRetries = acquired.retries;
            device.lost.then(info => fallback('Device lost: ' + info.message));
            device.addEventListener('uncapturederror', e => {
                e.preventDefault();
                fallback(e.error.message);
            });
            const data = new Uint8Array(memory().buffer, wasm.tenon_shader());
            const code = new TextDecoder().decode(data.slice(0, data.indexOf(0)));
            const target = world.cloneNode(false);
            canvas.dataset.preparing = 'pipelines';
            const compute = await pipeline(device,target,code,software,canvas,monitor,
                (limit,total,vertices)=>{ usage = [limit,total,vertices]; });
            if (failed || closing) return device.destroy();
            usage[0] = Math.min(device.limits.maxBufferSize,device.limits.maxStorageBufferBindingSize);
            engine = wasm;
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
        } finally { delete canvas.dataset.preparing; }
    }
    function rays(width, limit, automatic) {
        if (limit || !automatic) {
            policy = null;
            return width;
        }
        const kind = !trace ? 'wasm' : software ? 'fallback' : 'device';
        if (policy?.kind!==kind || policy?.width!==width)
            policy = adaptive(width,kind,matchMedia('(pointer: coarse)').matches);
        return policy.current;
    }
    function tune(ms,changing) {
        if (!policy || document.hidden) return;
        if (policy.sample(ms,changing)) active();
    }
    function cpu(ms) {
        if (!trace) tune(ms, +canvas.dataset.coverage===1 && !+canvas.dataset.cached);
    }
    function report(engine) {
        if (trace) return;
        const data = engine.tenon_refinement();
        const film = Math.min(canvas.width, Math.max(+canvas.dataset.rays,Math.min(2560,+canvas.dataset.rays*4)));
        Object.assign(canvas.dataset,{film,rows:Math.max(1,Math.round(canvas.height*film/canvas.width)),
            motion:!(data&1<<17)?'none':!(data&1<<18)?'camera':data&1<<19?'surface':'mixed',
            passes:data&255,coverage:(data>>8)&255,cached:(data>>16)&1,tracking:(data>>17)&1});
    }
    /** A game can exit inside present without requesting another frame.
     * Wait for presentation and timestamp readback, including both slots. */
    async function finish() {
        closing = true;
        try {
            await Promise.all(pending);
        } finally {
            releaseTrace();
            active = null;
        }
    }
    return {api, prepare, rays, report, cpu, finish, lens:()=>trace?.expose, busy:drain=>!!trace && pending.size>=(drain?1:2)};
}
export {adaptive};
