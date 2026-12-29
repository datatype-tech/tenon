import {atlasChanges,writeSpans} from './transfers.js';
import {camera} from './still.js';
// Trim a large allocation only when at least half is idle. Keep input
// buffers through short LOD changes. Never replace active temporal history.
const excess = (size,n) => size>=2*n && size-n>=4*1024*1024;
export async function pipeline(device,world,code,software,canvas,monitor,storage) {
    const stage = GPUShaderStage.COMPUTE;
    const entries = Array.from({length:8},(_,binding)=>({binding,visibility:stage,
        buffer:{type:binding<6?'read-only-storage':'storage'}}));
    // Postprocessing only needs frame constants, film, output and scratch.
    // Neither layout exceeds the default eight storage bindings per stage.
    const post = [0,6,7,8];
    const group = device.createBindGroupLayout({entries});
    const look = device.createBindGroupLayout({entries:post.map(binding=>
        entries[binding] || {binding,visibility:stage,buffer:{type:'storage'}})});
    const layouts = [group,look].map(g=>device.createPipelineLayout({bindGroupLayouts:[g]}));
    const module = device.createShaderModule({label:'Tenon BVH',code});
    const errors = (await module.getCompilationInfo()).messages.filter(m=>m.type==='error');
    if (errors.length) throw new Error(errors.map(m=>m.lineNum+' '+m.message).join('\n'));
    const programs = await Promise.all(['raygen','estimate','denoise','resolve'].map((entryPoint,i)=>
        device.createComputePipelineAsync({layout:layouts[+(i>=2)],compute:{module,entryPoint}})));
    const buffers = [], timers = [], staging = [];
    const present = presentation(device,world,software,staging);
    const idle = new Uint8Array(9);
    let bind, final, previous = -1, prevAtlas = -1, prevSize = -1;
    const {maxBufferSize,maxStorageBufferBindingSize,maxTextureDimension2D} = device.limits;
    const limit = Math.min(maxBufferSize,maxStorageBufferBindingSize);
    function launch(memory,ptr) {
        const from = new Uint32Array(memory,ptr,6);
        const bytes = new Uint32Array(memory,ptr+24,8);
        const [w,h,pitch,revision,atlas] = new Uint32Array(memory,ptr+56,5);
        const [spans,count,active,resident,capacity,budget,hits,evictions] = new Uint32Array(memory,ptr+76,8);
        const pool = active ? {active,resident,capacity,budget,hits,evictions,written:0} : undefined;
        const denoise = !!new Float32Array(memory,from[0]+(184*4+3)*4,1)[0];
        const scratch = denoise ? w*h*4 : 64;
        if (scratch>limit || w>maxTextureDimension2D || h>maxTextureDimension2D || bytes.some(n=>n>limit))
            throw new Error('Scene exceeds WebGPU limits');
        const [cached,passes] = new Float32Array(memory,from[0]+54*4,2);
        const [channel,phase] = new Float32Array(memory,from[0]+37*4,2);
        const tracking = new Float32Array(memory,from[0]+(176*4+3)*4,1)[0];
        const reset = !cached && !phase && !tracking;
        let scene = 0, film = 0, written = 0, used = denoise ? scratch : 0;
        const encoder = device.createCommandEncoder();
        const edits = new Uint32Array(memory,ptr+124,7);
        const patch = !pool && edits[6] && edits[6]===previous;
        const changes = atlasChanges(memory,ptr+108,prevAtlas,prevSize,bytes[5]);
        let old, traffic = {textureWritten:0,textureCopied:0};
        for (let i=0;i<9;i++) {
            const n = i===8 ? scratch : bytes[i];
            const size = buffers[i]?.size || 0;
            const spare = excess(size,n);
            idle[i] = spare ? Math.min(60,idle[i]+1) : 0;
            const trim = (i===6 || i===7) ? spare && reset : idle[i]===60;
            const shrink = ((i===1 && pool) || (i===5 && changes.streamed)) && size-n>=4096;
            const fresh = !buffers[i] || size<n || trim || shrink;
            if (fresh) {
                if (i===5 && changes.retain) old=buffers[i];
                else buffers[i]?.destroy();
                const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST |
                              (i===7 || i===5 ? GPUBufferUsage.COPY_SRC : 0);
                const size = Math.min(limit,Math.max(64,Math.ceil(n/4096)*4096));
                buffers[i] = device.createBuffer({size,usage});
                bind=final=null;
            }
            if (i<5) scene+=buffers[i].size;
            if (i>=6) film+=buffers[i].size;
            if (i<8) used+=n;
            if (i>=6 || !n) continue;
            if (!fresh && i>0 && i<5 && previous===revision) continue;
            if (i===5) {
                if (!fresh && atlas===prevAtlas && prevSize===n) continue;
                traffic=changes.apply(device,encoder,from[i],buffers[i],old,fresh);
                written+=traffic.textureWritten;
                continue;
            }
            if (!fresh && patch && i>0) {
                if (i<4) written+=writeSpans(device,buffers[i],memory,from[i],n,edits[2*i-2],edits[2*i-1]);
                // A refit preserves the face permutation in binding 4.
                continue;
            }
            if (i===1 && pool) {
                if (!fresh) {
                    pool.written=writeSpans(device,buffers[1],memory,from[1],n,spans,count);
                    written+=pool.written;
                    continue;
                }
                // Resizing invalidates inactive slots too.
                pool.written=n;
            }
            written+=n;
            device.queue.writeBuffer(buffers[i],0,memory,from[i],n);
        }
        const texture = buffers[5].size;
        const stats = {scene,texture,film,total:scene+texture+film,used,written,...traffic};
        if (pool) stats.pool={...pool,binding:limit,fixed:stats.total-capacity*4608};
        storage?.(limit,stats.total,buffers[1].size);
        monitor?.storage?.(stats);
        previous = revision;
        prevAtlas = atlas;
        prevSize = bytes[5];
        bind ??= device.createBindGroup({layout:group,entries:buffers.slice(0,8).map((buffer,binding)=>
            ({binding,resource:{buffer}}))});
        final ??= device.createBindGroup({layout:look,entries:post.map(binding=>
            ({binding,resource:{buffer:buffers[binding]}}))});
        const [columns,rows] = new Float32Array(memory,from[0]+42*4,2);
        const [velocity,fixed] = new Float32Array(memory,from[0]+185*16,2);
        const motion = !tracking ? 'none' : !velocity ? 'camera' : fixed ? 'surface' : 'mixed';
        Object.assign(canvas.dataset,{film:w,rows:h,tracking,motion,passes,coverage:Math.min(passes,phase+1),cached});
        const timing = monitor?.measuring() && device.features?.has('timestamp-query')
            ? (timers.pop() || makeTimer(device)) : null;
        for (const [i,program] of programs.entries()) {
            if (i<2 && cached) continue;
            if (i===1 && (channel || phase+1>=passes)) continue;
            if (i===2 && !denoise) continue;
            const pass = encoder.beginComputePass(timing?.writes());
            pass.setPipeline(program);
            pass.setBindGroup(0,i>=2 ? final : bind);
            pass.dispatchWorkgroups(Math.ceil((i?w:columns)/8),Math.ceil((i?h:rows)/8));
            pass.end();
        }
        const serial = (+canvas.dataset.submitted || 0) + 1;
        timing?.copy(encoder);
        const done = present(encoder,buffers[7],pitch,w,h);
        launch.expose ??= camera(device,module,layouts[0],group,buffers);
        launch.expose.frame(new Float32Array(memory,from[0],16),w,h,pitch);
        old?.destroy();
        if (!timing) return done;
        const read = timing.measure(serial, cached, denoise, monitor).then(()=>timers.push(timing));
        return Promise.all([done,read]);
    }
    launch.invalidate = () => {previous=prevAtlas=prevSize=-1;};
    launch.release = () => {
        for (const resource of [...buffers,...staging,...timers]) resource.destroy();
    };
    return launch;
}
function presentation(device,world,software,pool) {
    const context = world.getContext(software ? '2d' : 'webgpu');
    if (!context) throw new Error('WebGPU canvas unavailable');
    if (!software) {
        context.configure({device,format:'rgba8unorm',alphaMode:'opaque',
            usage:GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT});
        return (encoder,buffer,pitch,w,h) => {
            if (world.width!==w || world.height!==h) { world.width=w; world.height=h; }
            encoder.copyBufferToTexture({buffer,bytesPerRow:pitch*4},
                {texture:context.getCurrentTexture()},[w,h]);
            device.queue.submit([encoder.finish()]);
            return device.queue.onSubmittedWorkDone();
        };
    }
    let sent = 0, presented = 0;
    return async (encoder,buffer,pitch,w,h) => {
        const serial = ++sent, size = pitch*h*4;
        let read = pool.pop();
        if (read && (read.size<size || excess(read.size,size))) { read.destroy(); read = null; }
        read ??= device.createBuffer({size,usage:GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
        encoder.copyBufferToBuffer(buffer,0,read,0,size);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        // Keep the previous image until the newest completed readback can replace it.
        if (serial > presented) {
            const data = new Uint8ClampedArray(read.getMappedRange(),0,size);
            if (world.width!==w || world.height!==h) { world.width=w; world.height=h; }
            context.putImageData(new ImageData(data,pitch,h),0,0,0,0,w,h);
            presented = serial;
        }
        read.unmap();
        pool.push(read);
    };
}

// The optional timestamp feature writes nanoseconds on the device timeline.
// Reuse a slot only after readback. No call synchronously waits for the GPU.
function makeTimer(device) {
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
