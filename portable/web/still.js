/** Drain both scopes even if a job or the first pop fails. Prefer the original
 * application exception over subsequent GPU errors or device loss.
 * @param device WebGPU device whose scope stack belongs to this render job.
 * @param work Allocation or rendering operation, synchronous or asynchronous.
 */
export async function gpuChecked(device,work) {
    device.pushErrorScope('validation');
    device.pushErrorScope('out-of-memory');
    let value,failed=false,reason;
    try {
        value=work();
        if (value && typeof value.then==='function') value=await value;
    } catch (error) {
        failed=true;
        reason=error;
    }
    const pop=async()=>device.popErrorScope();
    const reports=await Promise.allSettled([pop(),pop()]);
    if (failed) throw reason;
    for (const report of reports) {
        if (report.status==='rejected') throw report.reason;
        if (report.value) throw new Error(report.value.message);
    }
    return value;
}

/** Freeze the last submitted scene. Each exposure owns its film, auxiliary
 * planes and readback, so cancellation cannot overwrite the live TAA buffers. */
export function camera(device,module,layout,group,buffers) {
    let frame, programs;
    const compile = () => programs ??= Promise.all(['expose','condition','refine','develop'].map(entryPoint =>
        device.createComputePipelineAsync({layout,compute:{module,entryPoint}})));
    function dispatch(encoder,pipeline,bind,width,height) {
        const pass=encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0,bind);
        pass.dispatchWorkgroups(Math.ceil(width/8),Math.ceil(height/8));
        pass.end();
    }

    async function shoot(ctx,options,signal,update) {
        const {pitch,rows,columns}=frame;
        const {width,height}=ctx.canvas;
        const {samples,ev,focus,iris,bounces}=options;
        const n=width*height, header=40;
        const goal=n*16+header;
        const limit=Math.min(device.limits.maxStorageBufferBindingSize,device.limits.maxBufferSize);
        if (width<160 || width>3840 || height<90 || height>2160 || goal>limit ||
            height!==Math.round(width*frame.height/frame.width) ||
            !Number.isInteger(bounces) || bounces<1 || bounces>8 ||
            !Number.isInteger(samples) || samples<1 || samples>256)
            throw new Error('Photo exceeds the active WebGPU frame or binding limit');
        const owned=[];
        const release=()=>{ for (const b of owned) b.destroy(); };
        const allocate=(size,usage)=>{
            const b=device.createBuffer({size,usage});
            owned.push(b);
            return b;
        };
        const U=GPUBufferUsage;
        const source=buffers.slice(0,6);
        signal.addEventListener('abort',release,{once:true});
        try {
            const pending=compile();
            pending.catch(()=>{}); /** A cancelled shoot can finish before compilation. */
            /** A photograph can require more memory than the preview. Keep a
             * failed allocation local to the camera so the game can resume. */
            let film,out,read,bind;
            await gpuChecked(device,()=>{
                film=allocate(n*16,U.STORAGE);
                out=allocate(goal,U.STORAGE|U.COPY_SRC|U.COPY_DST);
                read=allocate(Math.max(n,pitch*rows)*4,U.COPY_DST|U.MAP_READ);
                bind=device.createBindGroup({layout:group,entries:[...source,film,out].map((buffer,binding)=>
                    ({binding,resource:{buffer}}))});
            });
            if (signal.aborted) return;
            if (frame.draft) {
                /** Show the last 3D frame immediately while the camera compiles. */
                const draft=device.createCommandEncoder();
                draft.copyBufferToBuffer(buffers[7],0,read,0,pitch*rows*4);
                device.queue.submit([draft.finish()]);
                await read.mapAsync(GPUMapMode.READ);
                if (signal.aborted) return;
                const thumb=typeof document==='undefined'?new OffscreenCanvas(columns,rows):document.createElement('canvas');
                thumb.width=columns;
                thumb.height=rows;
                const data=new Uint8ClampedArray(read.getMappedRange(),0,pitch*rows*4);
                thumb.getContext('2d').putImageData(new ImageData(data,pitch,rows),0,0);
                ctx.drawImage(thumb,0,0,width,height);
                read.unmap();
            }
            const [expose,condition,refine,develop]=await pending;
            const args=new Uint32Array([0,samples,0,0,0,0,0,bounces,width,height]);
            new Float32Array(args.buffer).set([2**ev,focus,iris],4);
            let strip=8, next=0;
            const stages=[condition,refine,develop];
            const planes=samples+stages.length;
            for (let plane=0;plane<planes;plane++) {
                const post=plane>=samples;
                const kernel=post ? stages[plane-samples] : expose;
                for (let row=0;row<height;) {
                    if (signal.aborted) return;
                    const start=performance.now();
                    const count=Math.min(strip,height-row);
                    args[0]=Math.min(plane,samples-1);
                    args[2]=row;
                    args[3]=count;
                    device.queue.writeBuffer(out,0,args);
                    const encoder=device.createCommandEncoder();
                    dispatch(encoder,kernel,bind,width,count);
                    row+=count;
                    const last=row===height && plane===planes-1;
                    const preview=frame.draft && row===height && plane<samples-1 && start>=next;
                    if (preview) dispatch(encoder,develop,bind,width,height);
                    const paint=last || preview;
                    if (paint) {
                        encoder.copyBufferToBuffer(out,header,read,0,n*4);
                    }
                    device.queue.submit([encoder.finish()]);
                    if (paint) {
                        await read.mapAsync(GPUMapMode.READ);
                        if (signal.aborted) return;
                        const pixels=new Uint8ClampedArray(read.getMappedRange(),0,n*4);
                        ctx.putImageData(new ImageData(pixels,width,height),0,0);
                        read.unmap();
                        next=performance.now()+120;
                    } else await device.queue.onSubmittedWorkDone();
                    if (signal.aborted) return;
                    const ms=performance.now()-start;
                    if (ms>45 && strip>8) strip/=2;
                    if (ms<12 && strip*width<131072 && strip<height) strip*=2;
                    update(Math.floor(1000*(plane*height+row)/(planes*height)));
                }
            }
        } finally {
            signal.removeEventListener('abort',release);
            release();
        }
    }
    shoot.frame=(view,columns,rows,pitch,draft=true)=>{
        frame={width:view[11],height:view[15],columns,rows,pitch,draft};
    };
    return shoot;
}
