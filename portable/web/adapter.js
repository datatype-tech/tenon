// An adapter belongs to a single GPU service instance. During browser
// startup or a service restart it may expire between the two requests.
// Acquire a fresh adapter before retrying. Never retry a shader failure.
export async function acquire(gpu, closing, wait = ms => new Promise(done => setTimeout(done, ms))) {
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
            const timer = optional && adapter.features?.has('timestamp-query');
            device = await adapter.requestDevice({requiredFeatures:timer ? ['timestamp-query'] : []});
            // requestDevice may resolve with an already lost GPUDevice.
            const lost = await Promise.race([device.lost, Promise.resolve()]);
            if (closing()) { device.destroy(); return; }
            if (lost) throw new Error('Device lost: ' + lost.message);
            return {device, software:!!adapter.info?.isFallbackAdapter, retries:pass};
        } catch (error) {
            device?.destroy();
            if (error.name === 'SecurityError' || error.name === 'NotAllowedError') throw error;
            optional = false;
            issue = error;
        }
    }
    throw issue || new Error('WebGPU adapter unavailable');
}
