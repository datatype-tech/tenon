import assert from 'node:assert/strict';

export function readings(script) {
    return script(`(async () => {
        let file;
        const make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
        URL.createObjectURL = blob => { file = blob; return make(blob); };
        HTMLAnchorElement.prototype.click = () => {};
        document.getElementById('trace').click();
        URL.createObjectURL = make;
        HTMLAnchorElement.prototype.click = click;
        return JSON.parse(await file.text()).samples;
    })()`);
}

export async function refinement({load, result, script, gpu, call}) {
    const report = () => readings(script);
    await resize({load,script,gpu,call,report});
    await silhouette({load,result,script,gpu});
    async function render(rays, ticks, demo=false) {
        await load(932,655,'?width=320&height=180&stride=1&debug=1&no-audio=1&aa=off&rays='+
            rays+'&ticks='+ticks+'&demo='+(demo?1:0),1);
        const state = await result();
        assert.equal(state.renderer,gpu?'webgpu':'wasm-rt');
        assert.equal(+state.ticks,ticks);
        assert.equal(+state.film,320);
        assert.equal(+state.rows,180);
        assert.equal(+state.passes,rays===160?4:1);
        assert.equal(+state.cached,demo?0:1);
        if (!demo && ticks>1) assert.equal(+state.retainedTriangles,+state.triangles);
        const trace = await report();
        assert.equal(trace.length,ticks);
        if (gpu) {
            const sizes = trace.map(s=>s.buffers);
            assert.ok(sizes.every(b=>b.scene+b.texture+b.film===b.total &&
                b.total>=b.used && b.used>=b.written && b.written>0));
            if (!demo) assert.ok(sizes[0].written > sizes.at(-1).written);
            assert.match(await script('document.getElementById("tenon-storage").textContent'),/MiB.*KiB/);
        } else assert.ok(trace.every(s=>!s.buffers));
        const timings = trace.filter(s=>s.gpu);
        if (timings.length) {
            assert.ok(gpu && timings.length===ticks);
            assert.ok(timings.every(s=>s.gpu.trace>=0 && s.gpu.resolve>=0 && s.gpu.estimate>=0));
            assert.ok(timings.filter(s=>s.film.coverage===s.film.passes).every(s=>s.gpu.estimate===0));
            assert.ok(timings.filter(s=>s.film.cached).every(s=>s.gpu.trace===0));
        }
        if (rays===160) {
            const expected = demo ? [1,2,3,4,1,1,1] : [1,2,3,4,4,4];
            assert.deepEqual(trace.map(s=>s.film.coverage), expected);
        }
        console.log(state.renderer,rays,ticks,trace.map(s=>s.film.coverage),timings.length);
        const layer = gpu || rays===160 ? '#world' : '#tenon-game';
        return script('document.querySelector("'+layer+'").toDataURL()');
    }
    const native = await render(320,2);
    assert.ok(native.length>2000);
    const refined = await render(160,6);
    assert.ok(native===refined,'Stationary reconstruction must equal native samples');
    const edited = await render(160,7,true);
    assert.ok(edited!==native);

    await load(932,655,'?demo=1&debug=1&no-audio=1&width=320&aa=taa&rays=160&ticks=17',1);
    const motion = await result();
    assert.equal(motion.renderer,gpu?'webgpu':'wasm-rt');
    const frames=await report();
    assert.ok(frames.every(s=>s.film.motion===(s.film.tracking?"camera":"none")));
    const tracked=frames.filter(s=>s.film.tracking).map(s=>s.tick);
    assert.deepEqual(tracked,[8,9,10,11,12]);
    assert.deepEqual(frames.slice(-5).map(s=>s.film.coverage),[1,2,3,4,1]);
    console.log(motion.renderer,'TAA camera tracking',tracked);
    if (gpu && motion.adapter==='fallback') {
        /** The same software adapter stays available to explicit WebGPU. Auto skips compilation. */
        const args='?demo=1&width=320&height=180&aa=off&rays=160&stride=1&ticks=7&no-audio=1&renderer=';
        let reference;
        for (const choice of ['software','auto']) {
            await load(932,655,args+choice,1);
            const state = await result();
            assert.equal(state.renderer,'wasm-rt');
            assert.equal(+state.ticks,7);
            if (choice==='auto') assert.equal(state.adapterSkipped,'software');
            const pixels=await script('document.querySelector("#world").toDataURL()');
            assert.ok(pixels.length>2000);
            reference ??= pixels;
            assert.equal(pixels===reference,true,'Automatic software fallback changed the rendered frame');
        }
    }
}

async function resize({load,script,gpu,call,report}) {
    async function dimensions() {
        return script(`(() => {
            const c = document.getElementById('tenon-game');
            const d = c.dataset;
            return [c.width,c.height,+d.rays,+d.ticks,d.renderer,d.state];
        })()`);
    }
    await load(1280,720,'?debug=1&no-audio=1&save=0&rays=112&aa=off',1);
    const before = await dimensions();
    assert.deepEqual(before.slice(0,3),[1280,720,112]);
    if (gpu) {
        /** Lower the player's live ray budget and check that the history
         * allocation shrinks after changing the actual traced resolution. */
        const choose = async (rays,film) => {
            await script("(()=>{const r=document.querySelector('[name=rays]');r.value='"+rays+
                "';r.dispatchEvent(new Event('input'));})()");
            for (let i=0;i<600;i++) {
                await new Promise(r=>setTimeout(r,50));
                if (await script('+document.querySelector("canvas").dataset.film')===film) {
                    const entry = (await report()).at(-1);
                    if (entry.film.width===film) return entry.buffers;
                }
            }
            throw new Error('Ray budget did not change');
        };
        const high = await choose(320,1280);
        const low = await choose(112,448);
        console.log('WebGPU bound bytes',high.total,low.total);
        assert.ok(high.film-low.film>8*1024*1024);
        assert.equal(high.scene,low.scene);
        assert.equal(high.texture,low.texture);
    }
    for (const [width,height,deviceScaleFactor,w] of [[640,400,1.5,960],[620,512,1,800]]) {
        const start = (await dimensions())[3];
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
        let frame;
        for (let i=0; i<500; i++) {
            await new Promise(r=>setTimeout(r,50));
            frame = await dimensions();
            if (frame[0]===w && frame[3]>start || frame[5]==='error') break;
        }
        assert.deepEqual(frame.slice(0,3),[w,w*9/16,112]);
        assert.ok(frame[3]>start);
        assert.deepEqual(frame.slice(4),[gpu?'webgpu':'wasm-rt','running']);
        console.log('resize',frame);
    }
}

async function silhouette({load,result,script,gpu}) {
    async function rgba(aa,rays,ticks) {
        const args = `?width=320&height=180&stride=1&no-audio=1&aa=`+aa+'&rays='+rays+'&ticks='+ticks;
        await load(932,655,args,1);
        const d = await result();
        assert.equal(+d.ticks,ticks);
        assert.equal(d.renderer,gpu?'webgpu':'wasm-rt');
        const layer = gpu || rays<320 ? '#world' : '#tenon-game';
        const data = await script(`(() => {
            const image = document.querySelector("${layer}");
            const canvas = document.createElement("canvas");
            canvas.width=320; canvas.height=180;
            const ctx=canvas.getContext('2d');
            ctx.drawImage(image,0,0);
            const pixels=ctx.getImageData(0,0,320,180).data;
            let raw='';
            for(let i=0;i<pixels.length;i+=8192)
                raw+=String.fromCharCode(...pixels.subarray(i,i+8192));
            return btoa(raw);
        })()`);
        return Buffer.from(data,'base64');
    }
    const reference=await rgba("ssaa4",320,2);
    const taa=await rgba("taa",320,4);
    assert.ok(new Set(reference).size>32,"Expected a nonuniform lit image");
    let max=0;
    for(let i=0;i<taa.length;i++) max=Math.max(max,Math.abs(taa[i]-reference[i]));
    assert.ok(max<=2, "TAA silhouette error "+max);
    assert.ok(taa.equals(await rgba("taa",127,36)), "Unequal tiles changed AA coverage");
    console.log(gpu?"WebGPU":"Wasm","TAA vs 4x SSAA, peak",max);
}
