import {meshStream} from './stream.js';

export function requests(memory) {
    const blocks=meshStream(memory);
    const {finish,...messages}=network(memory);
    return {stats:blocks.stats,busy:blocks.busy,imports:{...messages,meshBlock:blocks.meshBlock},
        finish(){ finish();blocks.finish(); }};
}

/** Copy both strings at dispatch. No view into the Wasm heap may outlive
 * the import that created it, including when a caller closes and reconnects. */
export function network(memory) {
    const tasks = new Map();
    const utf8 = new TextDecoder();
    function read(p) {
        const bytes = new Uint8Array(memory().buffer, p);
        return utf8.decode(bytes.slice(0, bytes.indexOf(0)));
    }
    function netAbort(slot) {
        tasks.get(slot)?.controller.abort();
        tasks.delete(slot);
    }
    async function send(task, url, body, timeout) {
        const timer = setTimeout(() => task.controller.abort(), timeout);
        try {
            const response = await fetch(url, {
                method:'POST', body, signal:task.controller.signal,
                redirect:'error', credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer'
            });
            const reader = response.body?.getReader();
            while (reader) {
                const {done, value} = await reader.read();
                if (done) break;
                if (task.size + value.length > task.bytes.length) {
                    task.result = -3;
                    task.controller.abort();
                    return;
                }
                task.bytes.set(value, task.size);
                task.size += value.length;
            }
            task.result = response.status * 65536 + task.size;
        } catch {
            task.result = task.controller.signal.aborted ? -2 : -1;
        } finally {
            clearTimeout(timer);
        }
    }
    return {
        netStart(slot, url, body, timeout) {
            netAbort(slot);
            const task = {controller:new AbortController(), bytes:new Uint8Array(32768), size:0, result:0};
            tasks.set(slot, task);
            send(task, read(url), read(body), timeout);
        },
        netPoll(slot, ptr, capacity) {
            const task = tasks.get(slot);
            if (!task) return -5;
            if (!task.result) return 0;
            tasks.delete(slot);
            if (task.size > capacity) return -3;
            if (task.result > 0)
                new Uint8Array(memory().buffer,ptr,task.size).set(task.bytes.subarray(0,task.size));
            return task.result;
        },
        netAbort,
        finish(){ for(const slot of tasks.keys()) netAbort(slot); }
    };
}
