/** Byte ranges from the previous texture revision that survive a mip change.
 * Wasm supplies disjoint destinations in ascending order. In-place uploads
 * must rewrite moved pixels because WebGPU forbids same-buffer copies. */
export function atlasChanges(memory, address, last, lastSize, size) {
    const [ptr,count,previous,bytes] = new Uint32Array(memory,address,4);
    const keep = count && previous && previous===last && bytes===lastSize;
    const ranges = keep ? new Uint32Array(memory,ptr,count*3) : null;
    return {
        streamed:!!previous,
        retain:!!ranges && bytes+size<=(128<<20),
        apply(device, encoder, source, dest, old, fresh) {
            let first = 0, written = 0, copied = 0;
            const gap = end => {
                if (end===first) return;
                device.queue.writeBuffer(dest,first,memory,source+first,end-first);
                written+=end-first;
            };
            if (ranges && (old || !fresh)) for (let i=0;i<ranges.length;i+=3) {
                const from = ranges[i], to = ranges[i+1], len = ranges[i+2];
                if (!len || ((from|to|len)&3) || to<first || from+len>bytes || to+len>size)
                    throw new Error('Invalid texture span');
                if (!fresh && from!==to) continue;
                gap(to);
                if (fresh) {
                    encoder.copyBufferToBuffer(old,from,dest,to,len);
                    copied+=len;
                }
                first=to+len;
            }
            gap(size);
            return {textureWritten:written,textureCopied:copied};
        }
    };
}

/** Both the page cache and a BVH refit publish disjoint byte ranges. */
export function writeSpans(device,buffer,memory,source,size,ptr,count) {
    const spans = new Uint32Array(memory,ptr,count*2);
    let written = 0;
    for (let i=0;i<spans.length;i+=2) {
        const at=spans[i], len=spans[i+1];
        if (!len || ((at|len)&3) || at+len>size) throw new Error('Invalid geometry span');
        device.queue.writeBuffer(buffer,at,memory,source+at,len);
        written+=len;
    }
    return written;
}

/** The optional timestamp feature writes nanoseconds on the device timeline.
 * Reuse a slot only after readback. No call synchronously waits for the GPU. */
export function makeTimer(device) {
    let count = 0;
    const querySet = device.createQuerySet({type:'timestamp',count:8});
    const resolve = device.createBuffer({size:64,usage:GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC});
    const read = device.createBuffer({size:64,usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
    return {
        destroy() { querySet.destroy(); resolve.destroy(); read.destroy(); },
        writes() {
            return {timestampWrites:{querySet,beginningOfPassWriteIndex:count++,endOfPassWriteIndex:count++}};
        },
        copy(encoder) {
            encoder.resolveQuerySet(querySet,0,count,resolve,0);
            encoder.copyBufferToBuffer(resolve,0,read,0,count*8);
        },
        async measure(serial,cached,denoise,monitor) {
            await read.mapAsync(GPUMapMode.READ);
            try {
                const values = new BigUint64Array(read.getMappedRange());
                const elapsed = i => Number(values[i+1] - values[i])/1e6;
                const trace = cached ? 0 : elapsed(0);
                const post = elapsed(count-2)+(denoise?elapsed(count-4):0);
                const estimate = count===(denoise?8:6) ? elapsed(2) : 0;
                if (trace>=0 && post>=0 && estimate>=0) monitor.timing(serial,trace,post,estimate);
            } finally { count = 0; read.unmap(); }
        }
    };
}

/** The prefix of the BVH leaf permutation holds one bit per possible TVT2 page. */
export const pagePrefix = 32768;

/** Only the used prefix crosses the GPU boundary. Never retain a Wasm address across
 * the await. The atlas handle may have retired and memory.grow can detach the heap. */
export function pageReadback(device, pool, memory, ptr, wasm) {
    const [id,bytes] = new Uint32Array(memory,ptr+152,2);
    if (!bytes || !wasm?.tenon_feedback) return;
    if (bytes>pagePrefix || bytes%4) throw new Error('Invalid virtual texture feedback size');
    const read = pool.pop() ?? device.createBuffer({size:pagePrefix,
        usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
    return {
        clear(encoder,source) { encoder.clearBuffer(source,0,bytes); },
        copy(encoder,source) { encoder.copyBufferToBuffer(source,0,read,0,bytes); },
        async merge() {
            try {
                await read.mapAsync(GPUMapMode.READ,0,bytes);
                const address = wasm.tenon_feedback(id,bytes);
                if (address) {
                    const data = new Uint32Array(read.getMappedRange(0,bytes));
                    const target = new Uint32Array(wasm.memory.buffer,address,data.length);
                    for (let i=0;i<data.length;i++) target[i]|=data[i];
                }
                read.unmap();
                pool.push(read);
            } catch (error) {
                read.destroy();
                throw error;
            }
        }
    };
}
