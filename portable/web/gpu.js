// WebGPU compute only. A work item launches camera rays through the BVH.
// A second compute pass reconstructs the image and a copy presents it.
export function graphics(memory, canvas, choice) {
    let device, trace, submitted = 0, forced = false, pending = 0, software = false;
    let active;
    let world = document.getElementById('world');
    const fallback = message => {
        trace = null;
        canvas.dataset.renderer = 'wasm-rt';
        if (active) active();
        if (message) {
            canvas.dataset.gpuMessage = message;
            console.warn('Tenon WebGPU:', message);
        }
        // A WebGPU canvas cannot acquire a 2D context after device loss.
        const old = document.getElementById('world');
        const fresh = old.cloneNode(false);
        fresh.hidden = true;
        old.replaceWith(fresh);
        world = fresh;
    };
    const api = {
        graphics() { return trace ? 1 : 0; },
        geometry(ptr) {
            if (!trace) return 0;
            try {
                const done = trace(memory().buffer, ptr);
                pending++;
                const serial = ++submitted;
                canvas.dataset.submitted = serial;
                done.then(() => {
                    if (trace) canvas.dataset.completed = serial;
                }).catch(e => fallback(e.message)).finally(()=>pending--);
                canvas.dataset.renderer = 'webgpu';
                world.hidden = false;
                return 1;
            } catch (error) {
                if (forced) throw error;
                fallback(error.message);
                return 0;
            }
        },
        rays(ptr, w, h, samples) {
            if (world.width !== w || world.height !== h) { world.width = w; world.height = h; }
            const data = new Uint8ClampedArray(memory().buffer, ptr, w*h*4);
            world.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
            world.hidden = false;
            canvas.dataset.rays = samples;
        }
    };
    async function prepare(wasm, refresh) {
        active = refresh;
        canvas.dataset.renderer = 'wasm-rt';
        if (choice === 'software' || choice === 'wasm') return;
        forced = choice === 'gpu' || choice === 'webgpu';
        if (choice !== 'auto' && !forced) throw new Error('Invalid renderer');
        try {
            if (!navigator.gpu) throw new Error(isSecureContext ? 'WebGPU unavailable' : 'WebGPU requires HTTPS');
            const adapter = await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
            if (!adapter) throw new Error('WebGPU adapter unavailable');
            software = !!adapter.info?.isFallbackAdapter;
            device = await adapter.requestDevice();
            device.lost.then(info => fallback('Device lost: ' + info.message));
            device.addEventListener('uncapturederror', e => {
                e.preventDefault();
                fallback(e.error.message);
            });
            const data = new Uint8Array(memory().buffer, wasm.tenon_shader());
            const code = new TextDecoder().decode(data.subarray(0, data.indexOf(0)));
            const target = world.cloneNode(false);
            trace = await pipeline(device,target,code,software);
            canvas.dataset.renderer = 'webgpu';
            canvas.dataset.adapter = software ? 'fallback' : 'device';
            const old = world;
            world = target;
            const launch = trace;
            trace = (...args) => {
                const ready = launch(...args);
                ready.then(() => {
                    if (trace) old.replaceWith(target);
                }).catch(()=>{});
                trace = launch;
                return ready;
            };
            refresh();
        } catch (error) {
            if (forced) throw error;
            fallback(error.message);
        }
    }
    function rays(width, limit) {
        if (limit) return width;
        if (!trace) return Math.min(width,192);
        if (software) return Math.min(width,320);
        return Math.min(width,matchMedia('(pointer: coarse)').matches ? 960 : 1280);
    }
    return {api, prepare, rays, busy:drain=>!!trace && pending>=(drain?1:2)};
}

async function pipeline(device,world,code,software) {
    const stage = GPUShaderStage.COMPUTE;
    const entries = Array.from({length:8},(_,binding)=>({binding,visibility:stage,
        buffer:{type:binding<6?'read-only-storage':'storage'}}));
    const group = device.createBindGroupLayout({entries});
    const layout = device.createPipelineLayout({bindGroupLayouts:[group]});
    const module = device.createShaderModule({label:'Tenon BVH',code});
    const errors = (await module.getCompilationInfo()).messages.filter(m=>m.type==='error');
    if (errors.length) throw new Error(errors.map(m=>m.lineNum+' '+m.message).join('\n'));
    const programs = await Promise.all(['raygen','resolve'].map(entryPoint=>
        device.createComputePipelineAsync({layout,compute:{module,entryPoint}})));
    // Software adapters can compute without an accelerated compositor.
    // Only those adapters need a staging copy for presentation.
    const present = presentation(device,world,software);
    const buffers = [];
    let bind, previous = -1, prevAtlas = -1, prevSize = -1;
    const {maxBufferSize,maxStorageBufferBindingSize,maxTextureDimension2D} = device.limits;
    const limit = Math.min(maxBufferSize,maxStorageBufferBindingSize);
    return (memory,ptr) => {
        const from = new Uint32Array(memory,ptr,6);
        const bytes = new Uint32Array(memory,ptr+24,8);
        const [w,h,pitch,revision,atlas] = new Uint32Array(memory,ptr+56,5);
        if (w>maxTextureDimension2D || h>maxTextureDimension2D || bytes.some(n=>n>limit))
            throw new Error('Scene exceeds WebGPU limits');
        if (world.width!==w || world.height!==h) { world.width=w; world.height=h; }
        for (let i=0;i<8;i++) {
            const n = bytes[i];
            const grow = !buffers[i] || buffers[i].size<n;
            if (grow) {
                buffers[i]?.destroy();
                const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST |
                              (i===7 ? GPUBufferUsage.COPY_SRC : 0);
                const size = Math.min(limit,Math.max(64,Math.ceil(n/4096)*4096));
                buffers[i] = device.createBuffer({size,usage});
                bind=null;
            }
            if (i>=6 || !n) continue;
            if (!grow && i>0 && i<5 && previous===revision) continue;
            if (!grow && i===5 && atlas===prevAtlas && prevSize===n) continue;
            device.queue.writeBuffer(buffers[i],0,memory,from[i],n);
        }
        previous = revision;
        prevAtlas = atlas;
        prevSize = bytes[5];
        bind ??= device.createBindGroup({layout:group,entries:buffers.map((buffer,binding)=>
            ({binding,resource:{buffer}}))});
        const encoder = device.createCommandEncoder();
        for (const program of programs) {
            const pass = encoder.beginComputePass();
            pass.setPipeline(program);
            pass.setBindGroup(0,bind);
            pass.dispatchWorkgroups(Math.ceil(w/8),Math.ceil(h/8));
            pass.end();
        }
        return present(encoder,buffers[7],pitch,w,h);
    };
}

function presentation(device,world,software) {
    const context = world.getContext(software ? '2d' : 'webgpu');
    if (!context) throw new Error('WebGPU canvas unavailable');
    if (!software) {
        context.configure({device,format:'rgba8unorm',alphaMode:'opaque',
            usage:GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT});
        return (encoder,buffer,pitch,w,h) => {
            encoder.copyBufferToTexture({buffer,bytesPerRow:pitch*4},
                {texture:context.getCurrentTexture()},[w,h]);
            device.queue.submit([encoder.finish()]);
            return device.queue.onSubmittedWorkDone();
        };
    }
    const pool = [];
    return async (encoder,buffer,pitch,w,h) => {
        const size = pitch*h*4;
        let read = pool.pop();
        if (read && read.size<size) { read.destroy(); read = null; }
        read ??= device.createBuffer({size,usage:GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
        encoder.copyBufferToBuffer(buffer,0,read,0,size);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const data = new Uint8ClampedArray(read.getMappedRange(),0,size);
        context.putImageData(new ImageData(data,pitch,h),0,0,0,0,w,h);
        read.unmap();
        pool.push(read);
    };
}
