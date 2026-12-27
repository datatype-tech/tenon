// The CPU mesh cache always has a drawable parent. The synchronous Wasm
// import only copies completed blocks. Fetches never retain a Wasm pointer.
const blockSize = 65536, capacity = 64, maxRequests = 4;
function hex(bytes) {
    return bytes.toHex?.() ?? Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}

async function download(key, signal) {
    const res = await fetch('pages/'+key+'.tpg',{signal,mode:'same-origin',redirect:'error'});
    if (!res.ok || !res.body || +res.headers.get('Content-Length')>blockSize)
        throw new Error('Mesh block HTTP '+res.status);
    const reader = res.body.getReader(), bytes = new Uint8Array(blockSize);
    let size = 0;
    try {
        for (;;) {
            const {value,done} = await reader.read();
            if (done) break;
            if (size+value.length>bytes.length) throw new Error('Oversized mesh block');
            bytes.set(value,size);
            size += value.length;
        }
    } finally {
        reader.releaseLock();
    }
    if (!size) throw new Error('Empty mesh block');
    const data = bytes.slice(0,size);
    // Native TVG decoding also checks the checksum of every individual page.
    if (globalThis.crypto?.subtle) {
        const hash = await crypto.subtle.digest('SHA-256',data);
        if (hex(new Uint8Array(hash))!==key) throw new Error('Mesh block hash mismatch');
    }
    return data;
}

export function meshStream(memory) {
    const cache = new Map(), active = new Map(), errors = new Map();
    let closed = false;
    let bytes = 0, requests = 0, received = 0, evicted = 0, failed = 0, reads = 0;
    function admit(key,data) {
        if (cache.size===capacity) {
            const oldest = cache.keys().next().value;
            bytes -= cache.get(oldest).length;
            cache.delete(oldest);
            evicted++;
        }
        cache.set(key,data);
        bytes += data.length;
    }
    async function request(key) {
        if (active.size>=maxRequests || active.has(key)) return;
        const last = errors.get(key);
        if (last?.retry>performance.now()) return;
        requests++;
        const controller = new AbortController();
        active.set(key,controller);
        const timer = setTimeout(()=>controller.abort(),10000);
        try {
            const data = await download(key,controller.signal);
            if (closed) return;
            received += data.length;
            errors.delete(key);
            admit(key,data);
        } catch (error) {
            if (closed) return;
            if (!last) console.warn('Tenon mesh',key,error.message);
            failed++;
            const delay = Math.min((last?.delay || 500)*2,30000);
            errors.set(key,{retry:performance.now()+delay,delay});
            if (errors.size>256) errors.delete(errors.keys().next().value);
        } finally {
            clearTimeout(timer);
            controller.abort();
            active.delete(key);
        }
    }
    function meshBlock(ptr,offset,out,length) {
        if (closed) return -1;
        const key = hex(new Uint8Array(memory().buffer,ptr,32));
        let data = cache.get(key);
        if (!out && !length && data) return 1;
        if (data) {
            cache.delete(key);
            cache.set(key,data);
        } else {
            const part = document.getElementById('tenon-block-'+key);
            if (!part) {
                void request(key);
                return 0;
            }
            const text = part.textContent;
            if (text.length>87384) return -1;
            data = Uint8Array.fromBase64?.(text) ?? Uint8Array.from(atob(text),c=>c.charCodeAt(0));
            admit(key,data);
        }
        if (!out && !length) return 1;
        if (offset<0 || length<1 || offset+length>data.length) return -1;
        new Uint8Array(memory().buffer,out,length).set(data.subarray(offset,offset+length));
        reads++;
        return 1;
    }
    function stats() {
        if (requests || reads) return {requests,received,reads,evicted,failed,bytes,
            cached:cache.size,pending:active.size,limit:capacity*blockSize};
    }
    function finish() {
        closed = true;
        for (const task of active.values()) task.abort();
        errors.clear();
        cache.clear();
        bytes = 0;
    }
    return {meshBlock,stats,finish,busy:()=>active.size>0};
}
