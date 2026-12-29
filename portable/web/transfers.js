// Byte ranges from the previous texture revision that survive a mip change.
// Wasm supplies disjoint destinations in ascending order. In-place uploads
// must rewrite moved pixels because WebGPU forbids same-buffer copies.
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

// Both the page cache and a BVH refit publish disjoint byte ranges.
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
