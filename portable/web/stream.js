/** The CPU mesh cache always has a drawable parent. The synchronous Wasm
 * import only copies completed blocks. Fetches never retain a Wasm pointer. */
const blockSize = 65536, capacity = 64, maxRequests = 4, maxQueued = 12;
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
    /** Native TVG decoding also checks the checksum of every individual page. */
    if (globalThis.crypto?.subtle) {
        const hash = await crypto.subtle.digest('SHA-256',data);
        if (hex(new Uint8Array(hash))!==key) throw new Error('Mesh block hash mismatch');
    }
    return data;
}

export function meshStream(memory) {
    const cache = new Map(), active = new Map(), errors = new Map();
    /** Store only digest strings. The Wasm heap may move before a slot opens.
     * Keep the in-flight and waiting windows together below cache capacity. */
    const queued = new Set();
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
    async function request(key, prefetch=false) {
        if (closed || active.has(key) || cache.has(key) || queued.has(key)) return;
        const last = errors.get(key);
        if (last?.retry>performance.now()) return;
        if (active.size>=maxRequests) {
            if (prefetch && queued.size<maxQueued) queued.add(key);
            return;
        }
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
            while (!closed && queued.size && active.size<maxRequests) {
                const next=queued.keys().next().value;
                queued.delete(next);
                void request(next);
            }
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
                void request(key,!out && !length);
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
            cached:cache.size,pending:active.size,queued:queued.size,limit:capacity*blockSize};
    }
    function finish() {
        closed = true;
        for (const task of active.values()) task.abort();
        queued.clear();
        errors.clear();
        cache.clear();
        bytes = 0;
    }
    return {meshBlock,stats,finish,busy:()=>active.size>0};
}

/** A shared-memory Wasm build needs an ordinary byte copy for TextDecoder. */
export function tileCoverage(wasm) {
    const start = wasm.tenon_tile_coverage?.();
    if (!start) return;
    const bytes = new Uint8Array(wasm.memory.buffer, start, 8192);
    const length = bytes.indexOf(0);
    if (length > 0) return JSON.parse(new TextDecoder().decode(bytes.slice(0,length)));
}

export function residency(metric,streaming) {
    const regions = metric(17)>0 ? {bytes:metric(16),budget:metric(17),readBytes:metric(18),
        evicted:metric(19),pending:metric(20),deferred:metric(21),spent:metric(22),
        files:metric(23),entities:metric(24),done:metric(25),total:metric(26),prepared:metric(27),
        hits:metric(28),cancelled:metric(29),failed:metric(30),prepareUs:metric(31),
        reused:metric(44),reusedBytes:metric(45),modelHits:metric(50),modelSaved:metric(51),
        modelBytes:metric(52),modelBudget:metric(53),modelMisses:metric(54),modelDrops:metric(55),
        reusedVertices:metric(56),sources:metric(60),requested:metric(61),resident:metric(62),
        prefetchErrors:metric(63),blocks:streaming()} : undefined;
    const pages = metric(0) ? {count:metric(0), resident:metric(4), bytes:metric(2),
        budget:metric(3), reads:metric(5), readBytes:metric(6), evicted:metric(7),
        pending:metric(8), limited:metric(9), blocks:streaming()} : undefined;
    const mips = metric(39)>0 ? {bytes:metric(32),budget:metric(33),readBytes:metric(34),
        promotions:metric(35),drops:metric(36),pending:metric(37),spent:metric(38),count:metric(39),
        failed:metric(40),limited:metric(41),roots:metric(42),staged:metric(43),
        tableBytes:metric(46),tiles:metric(47),tilePending:metric(48),tileLimited:metric(49),
        sampled:metric(57),prioritized:metric(58),feedbackBytes:metric(59),blocks:streaming()} : undefined;
    return {pages,regions,mips};
}

export function regionStats(r,english) {
    const size = (n,budget) => Math.ceil(n/1024)+' / '+Math.ceil(budget/1024)+' KiB';
    let info=(english?' · Regions ':' · 分区 ')+size(r.bytes,r.budget)+' · '+r.pending+
        (english?' pending':' 待读取');
    if (r.modelBudget) info+=(english?' · Models ':' · 模型 ')+size(r.modelBytes,r.modelBudget)+
        ' · '+r.modelHits+(english?' hits':' 次命中');
    return info;
}
