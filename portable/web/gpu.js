import {pixels} from './pixels.js';
import {pipeline} from './compute.js';
// WebGPU compute only. A work item launches camera rays through the BVH.
// Reconstruct missing samples, apply the display pass and present by copy.
export function graphics(memory, canvas, choice, monitor, fail) {
    let usage = [0,0,0];
    let device, trace, submitted = 0, forced = false, software = false;
    const pending = new Set();
    let closing = false;
    let active, policy, failed = false;
    let world = document.getElementById('world');
    const fallback = message => {
        if (failed || (closing && !pending.size)) return;
        failed = true;
        trace = null;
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
        // A WebGPU canvas cannot acquire a 2D context after device loss.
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
                const done = trace(memory().buffer, ptr);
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
            let adapter = await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
            if (!adapter) await new Promise(done=>setTimeout(done,100));
            if (closing) return;
            adapter ??= await navigator.gpu.requestAdapter();
            if (!adapter) throw new Error('WebGPU adapter unavailable');
            software = !!adapter.info?.isFallbackAdapter;
            const features = adapter.features?.has('timestamp-query') ? ['timestamp-query'] : [];
            device = await adapter.requestDevice({requiredFeatures:features});
            if (closing) return device.destroy();
            device.lost.then(info => fallback('Device lost: ' + info.message));
            device.addEventListener('uncapturederror', e => {
                e.preventDefault();
                fallback(e.error.message);
            });
            const data = new Uint8Array(memory().buffer, wasm.tenon_shader());
            const code = new TextDecoder().decode(data.slice(0, data.indexOf(0)));
            const target = world.cloneNode(false);
            const compute = await pipeline(device,target,code,software,canvas,monitor,
                (limit,total,vertices)=>{ usage = [limit,total,vertices]; });
            if (failed || closing) return device.destroy();
            usage[0] = Math.min(device.limits.maxBufferSize,device.limits.maxStorageBufferBindingSize);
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
        const update = policy.sample(ms,changing);
        if (policy.slow && software && trace && !forced) {
            fallback('WebGPU software adapter exceeded the live frame budget. Switching to CPU rays.');
        } else if (update) active();
    }
    function cpu(ms) {
        if (!trace) tune(ms, +canvas.dataset.coverage===1 && !+canvas.dataset.cached);
    }
    function report(engine) {
        if (trace) return;
        const data = engine.tenon_refinement();
        const film = Math.min(canvas.width, Math.max(+canvas.dataset.rays,Math.min(2560,+canvas.dataset.rays*4)));
        Object.assign(canvas.dataset,{film,rows:Math.max(1,Math.round(canvas.height*film/canvas.width)),
            passes:data&255,coverage:(data>>8)&255,cached:(data>>16)&1,tracking:(data>>17)&1});
    }
    // A game can exit inside present without requesting another frame.
    // Wait for presentation and timestamp readback, including both slots.
    async function finish() {
        closing = true;
        await Promise.all(pending);
        trace?.release?.();
        trace = null;
    }
    return {api, prepare, rays, report, cpu, finish, lens:()=>trace?.expose, busy:drain=>!!trace && pending.size>=(drain?1:2)};
}

// Adjust only the automatic, interactive setting. Reject isolated spikes
// and keep the chosen lattice while the camera is settling. Cached frames
// are deliberately excluded from estimates of ray-tracing throughput.
export function adaptive(width,kind,touch) {
    const hardware = kind==='device';
    const ceiling = Math.min(width, hardware ? (touch?1280:1920) : 320);
    const floor = Math.min(ceiling, hardware ? Math.max(320,Math.ceil(width/4)) : 128);
    const initial = hardware ? (touch?960:1280) : kind==='wasm' ? 192 : 160;
    const target = hardware ? 27 : 70;
    const window = [];
    let delay = 1, slow = 0;
    return {
        current:Math.min(ceiling,initial), kind, width, slow:false,
        sample(ms,changing) {
            if (!(ms>0 && Number.isFinite(ms))) return false;
            // Some browsers expose a CPU-based WebGPU device. In automatic
            // mode try it, then leave it only after repeated long stalls.
            if (kind==='fallback') {
                slow = ms>500 ? slow+1 : 0;
                this.slow = slow>=2;
            }
            if (!changing) { window.length=0; return false; }
            if (delay>0) { delay--; return false; }
            window.push(ms);
            if (window.length<5) return false;
            const median = window.slice().sort((a,b)=>a-b)[2];
            window.shift();
            if (median<=target*1.35 && median>=target*0.63) return false;
            const factor = Math.max(0.65,Math.min(1.2,Math.sqrt(target/median)));
            const next = Math.max(floor,Math.min(ceiling,Math.round(this.current*factor/16)*16));
            if (next===this.current) return false;
            this.current = next;
            delay = 8;
            window.length = 0;
            return true;
        }
    };
}
