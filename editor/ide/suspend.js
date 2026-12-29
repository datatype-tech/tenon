// Appended by the editor to the isolated debug player only. A pause
// suspends the actual Wasm invocation. No input, update or draw is replayed.
function suspend(canvas, engine, stack, rewind, fail, rules) {
    const target = document.querySelector('script[data-ide]')?.dataset.ide;
    const active = target && parent !== window;
    const send = (type, value) => parent.postMessage({tenon:'player', type, value}, target);
    const enabled = new Map(), counts = new Map(), last = new Map();
    function configure(settings) {
        enabled.clear();
        for (const [id, watch, skip] of settings) enabled.set(id, {watch, skip});
    }
    configure(rules);
    let point = 0, serial = 0, stopped = false, values, step = false;
    const utf = new TextDecoder();
    function read(ptr, max) {
        const buf = engine().memory.buffer, start = ptr >>> 0;
        const src = new Uint8Array(buf, start, Math.min(buf.byteLength - start, max + 1));
        const end = src.indexOf(0);
        return end === -1 ? utf.decode(src.slice(0, max)) + '…' : utf.decode(src.slice(0, end));
    }
    function inspectLine(id) {
        if (!active) return 0;
        const rule = enabled.get(id);
        if (rule) {
            const seen = (counts.get(id) || 0) + 1;
            counts.set(id, seen);
            if (!step && (seen <= rule.skip || (rule.watch && performance.now() - last.get(id) < 50))) return 0;
        } else if (!step) return 0;
        values = Object.create(null);
        point = id;
        return 1;
    }
    function inspectValue(name, type, number, integer, text) {
        const key = read(name, 96);
        if (type === 0) values[key] = Number.isFinite(number) ? number : String(number);
        if (type === 1) values[key] = Number.isSafeInteger(Number(integer)) ? Number(integer) : String(integer);
        if (type === 2) values[key] = !!number;
        if (type === 3) values[key] = read(text, 1024);
    }
    function suspendLine(id) {
        const vm = engine();
        if (vm.asyncify_get_state() === 2) {
            vm.asyncify_stop_rewind();
            return 1;
        }
        if (point !== id && !inspectLine(id)) return 0;
        point = 0;
        const pause = step || !enabled.get(id)?.watch;
        const visit = counts.get(id) || 1;
        send('statement', {id, visit, values, pause, serial: ++serial});
        if (pause) {
            step = false;
            stopped = true;
            canvas.dataset.suspended = id;
            vm.asyncify_start_unwind(stack());
        } else last.set(id, performance.now());
        return 1;
    }
    function resume(next) {
        if (!stopped) return;
        step = next;
        stopped = false;
        delete canvas.dataset.suspended;
        send('continued', serial);
        try { rewind(); } catch (error) { fail(error); }
    }
    addEventListener('message', e => {
        if (!active || e.origin !== target || e.source !== parent || e.data?.tenon !== 'editor') return;
        const {action, settings, token} = e.data;
        if (action === 'statements') configure(settings);
        if (token !== serial) return;
        if (action === 'next' || action === 'continue') resume(action === 'next');
    });
    addEventListener('keydown', e => {
        if (!stopped || !['F6', 'F10'].includes(e.code)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) resume(e.code === 'F10');
    }, true);
    return {imports:{inspectLine, inspectValue, suspendLine}, waiting:() => stopped};
}
