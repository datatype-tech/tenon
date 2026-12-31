const pause = ms => new Promise(done => setTimeout(done, ms));

/** An adapter belongs to a single GPU service instance. During browser
 * startup or a service restart it may expire between the two requests.
 * Acquire a fresh adapter before retrying. Never retry a shader failure. */
export async function acquire(gpu, closing, {wait=pause,hardwareOnly=false}={}) {
    let issue, optional = true;
    for (let pass = 0; pass < 3; pass++) {
        if (pass) await wait(pass === 1 ? 100 : 300);
        if (closing()) return;
        let device;
        try {
            const adapter = pass ? await gpu.requestAdapter() :
                await gpu.requestAdapter({powerPreference:'high-performance'});
            if (closing()) return;
            if (!adapter) {
                if (pass === 0 || (issue && pass === 1)) continue;
                break;
            }
            /** Software WebGPU pays compilation and readback costs on the CPU. Automatic
             * playback can keep the Wasm tracer without allocating a GPUDevice at all. */
            const software = !!(adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter);
            if (software && hardwareOnly) return {software,retries:pass};
            const timer = optional && adapter.features?.has('timestamp-query');
            device = await adapter.requestDevice({requiredFeatures:timer ? ['timestamp-query'] : []});
            /** requestDevice may resolve with an already lost GPUDevice. */
            const lost = await Promise.race([device.lost, Promise.resolve()]);
            if (closing()) { device.destroy(); return; }
            if (lost) throw new Error('Device lost: ' + lost.message);
            return {device, software, retries:pass};
        } catch (error) {
            device?.destroy();
            if (error.name === 'SecurityError' || error.name === 'NotAllowedError') throw error;
            optional = false;
            issue = error;
        }
    }
    throw issue || new Error('WebGPU adapter unavailable');
}

/** Adjust only the automatic, interactive setting. Reject isolated spikes
 * and keep the chosen lattice while the camera is settling. Cached frames
 * are deliberately excluded from estimates of ray-tracing throughput. */
export function adaptive(width,kind,touch) {
    const hardware = kind==='device';
    const ceiling = Math.min(width, hardware ? (touch?1280:1920) : 320);
    const floor = Math.min(ceiling, hardware ? Math.max(320,Math.ceil(width/4)) : 128);
    const initial = hardware ? (touch?960:1280) : kind==='wasm' ? 192 : 160;
    const target = hardware ? 27 : 70;
    const window = [];
    let delay = 1;
    return {
        current:Math.min(ceiling,initial), kind, width,
        sample(ms,changing) {
            if (!(ms>0 && Number.isFinite(ms))) return false;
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
