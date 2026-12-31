/** One outstanding GPU frame may overlap simulation. Once both presentation
 * slots are in flight, the live game still consumes controls and mixes sound.
 * A fixed-length recording or debugger step keeps its exact cadence. */
export function clock(gpu, monitor, studio, keep, limit, stride) {
    let previous, lag = 0;
    document.addEventListener('visibilitychange', () => { previous = undefined; });
    const advance = (now,ticks,restoring,resize) => {
        if (document.hidden || studio.active() || monitor.skip()) {
            previous = undefined;
            return null;
        }
        const busy = gpu.busy(resize || (limit && ticks >= limit));
        if (busy && (limit || restoring || monitor.frozen())) {
            if (!restoring && ticks < limit) keep();
            return null;
        }
        if (restoring) return {steps:0, skip:false};
        if (monitor.stepping() && (!limit || ticks < limit)) {
            lag = 0;
            previous = undefined;
            return {steps:1, skip:false};
        }
        if (limit) return {steps:Math.min(stride, limit - ticks), skip:false};
        lag += previous === undefined ? 1 : Math.min(8, Math.max(0, now - previous) * .06);
        previous = now;
        const steps = Math.floor(lag);
        if (!steps) return null;
        lag -= steps;
        return {steps, skip:busy};
    };
    advance.reset = () => { previous = undefined; lag = 0; };
    return advance;
}

/** Count completed work, not CPU submission bursts. A moving window starts
 * over after a pause, a hidden tab or a backend change. */
export function cadence() {
    const times=[];
    let backend;
    return {
        reset() { times.length=0; },
        complete(renderer,now) {
            if (renderer!==backend) times.length=0;
            backend=renderer;
            times.push(now);
            if (times.length>31) times.shift();
        },
        fps() {
            const span=times.at(-1)-times[0];
            return times.length>1 && span>0 ? 1000*(times.length-1)/span : 0;
        }
    };
}
