/** Appended by the editor to the isolated debug player only. A pause
 * suspends the actual Wasm invocation. No input, update or draw is replayed. */
function suspend(canvas, engine, stack, rewind, fail, rules) {
    const target = document.querySelector('script[data-ide]')?.dataset.ide;
    const active = target && parent !== window;
    const send = (type, value) => parent.postMessage({tenon:'player', type, value}, target);
    const enabled = new Map(), counts = new Map(), last = new Map();
    function configure(settings) {
        enabled.clear();
        for (const [id, watch, skip, condition] of settings) enabled.set(id, {watch, skip, condition});
    }
    configure(rules);
    let point = 0, serial = 0, stopped = false, values, step, pause;
    const frames = [];
    /** Compiled slots are immutable. Editing a breakpoint during playback can only change rules. */
    const writable = new Map(rules.map(row => [row[0], row[4] || []]));
    let pending = new Map(), pausedAt = 0;
    function collect(edits) {
        const slots = writable.get(pausedAt) || [];
        const result = new Map();
        if (!Array.isArray(edits) || edits.length > slots.length) return false;
        for (const change of edits) {
            if (!Array.isArray(change) || change.length !== 3) return false;
            const [name, kind, data] = change;
            const slot = slots.findIndex(([field, type]) => field === name && type === kind);
            if (slot < 0 || result.has(slot) || !Object.hasOwn(values, name)) return false;
            if (kind === 'number' && Number.isFinite(data)) result.set(slot, data);
            else if (kind === 'bool' && typeof data === 'boolean') result.set(slot, data ? 1n : 0n);
            else if (kind === 'integer' && typeof data === 'string' && /^-?(0|[1-9]\d{0,18})$/.test(data)) {
                const n = BigInt(data);
                if (BigInt.asIntN(64, n) !== n) return false;
                result.set(slot, n);
            } else if (kind === 'string' && typeof data === 'string' && data.length <= 512) {
                const codes = Array.from(data, ch => ch.codePointAt(0));
                if (codes.length > 256 || codes.some(n => !n || (n >= 0xd800 && n <= 0xdfff))) return false;
                result.set(slot, codes);
            } else return false;
        }
        pending = result;
        return true;
    }
    const debugPending = slot => Number(pending.has(slot));
    const debugNumber = slot => pending.get(slot);
    function debugData(slot, index) {
        const value = pending.get(slot);
        if (Array.isArray(value)) return BigInt(index === -1 ? value.length : value[index]);
        return value;
    }
    function debugPush() {
        frames.push(0);
    }
    function debugPop() {
        if (!frames.length) throw Error('Bid debugger call stack underflow');
        frames.pop();
        if (step && frames.length < step.depth) step.returned = true;
        if (step && !frames.length && step.mode !== 'until') step.mode = 'next';
    }
    function reached(id) {
        if (!step) return false;
        if (step.mode === 'until') return id === step.id;
        if (step.mode === 'next') return true;
        if (step.mode === 'over') return frames.length <= step.depth;
        return step.returned && frames.length < Math.max(2, step.depth);
    }
    const utf = new TextDecoder();
    function read(ptr, max) {
        const buf = engine().memory.buffer, start = ptr >>> 0;
        const src = new Uint8Array(buf, start, Math.min(buf.byteLength - start, max + 1));
        const end = src.indexOf(0);
        return end === -1 ? utf.decode(src.slice(0, max)) + '…' : utf.decode(src.slice(0, end));
    }
    function inspectLine(id) {
        if (!active) return 0;
        if (!frames.length) throw Error('Missing Bid debugger function entry');
        frames[frames.length - 1] = id;
        const rule = enabled.get(id);
        pause = reached(id);
        if (rule) {
            const seen = (counts.get(id) || 0) + 1;
            counts.set(id, seen);
            if (!pause && (seen <= rule.skip || (rule.watch && performance.now() - last.get(id) < 50))) return 0;
            pause ||= !rule.watch;
        } else if (!pause) return 0;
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
    function matches(condition) {
        if (!condition) return true;
        let [key, kind, op, target] = condition;
        let value = values[key];
        if (value === undefined || (kind === 'number' && !Number.isFinite(value))) return false;
        if (kind === 'integer') {
            value = BigInt(value);
            target = BigInt(target);
        }
        switch (op) {
            case '==': return value === target;
            case '!=': return value !== target;
            case '<': return value < target;
            case '>': return value > target;
            case '<=': return value <= target;
            case '>=': return value >= target;
            default: return false;
        }
    }
    function suspendLine(id) {
        const vm = engine();
        if (vm.asyncify_get_state() === 2) {
            vm.asyncify_stop_rewind();
            if (id !== pausedAt) throw Error('Bid rewind stopped at a different statement');
            return pending.size ? 2 : 1;
        }
        if (point !== id && !inspectLine(id)) return 0;
        point = 0;
        if (!reached(id) && !matches(enabled.get(id)?.condition)) return 0;
        const visit = counts.get(id) || 1;
        const stackIds = frames.slice(-64).reverse();
        send('statement', {id, visit, values, pause, stackIds, depth:frames.length, serial: ++serial});
        if (pause) {
            step = null;
            stopped = true;
            pausedAt = id;
            canvas.dataset.suspended = id;
            vm.asyncify_start_unwind(stack());
        } else last.set(id, performance.now());
        return 1;
    }
    function resume(mode, id, edits = []) {
        if (!stopped || !['continue','next','over','out','until'].includes(mode)) return;
        if (mode === 'until' && (!Number.isInteger(id) || id <= 0 || id > 16384)) return;
        if (!collect(edits)) return send('rejected', serial);
        step = mode === 'continue' ? null : {mode, id, depth:frames.length, returned:false};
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
        resume(action, e.data.id, e.data.edits);
    });
    addEventListener('keydown', e => {
        if (!stopped || !['F6', 'F10'].includes(e.code)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) {
            const mode = e.code === 'F6' ? 'continue' : e.shiftKey ? 'out' :
                e.ctrlKey || e.metaKey ? 'over' : 'next';
            send('step-key', {mode, serial});
        }
    }, true);
    const imports = {debugPush, debugPop, inspectLine, inspectValue, suspendLine,
                     debugPending, debugNumber, debugData};
    return {imports, waiting:() => stopped};
}
