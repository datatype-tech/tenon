import {softwareLayers} from './software_layers.mjs';
import {browser} from './chrome.mjs';
import {watchResources,checkRelease} from './meridian.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const [base,offline,plain]=process.argv.slice(2);
const gpu=process.env.TENON_TEST_RENDERER==='gpu';
const canvas='document.getElementById("tenon-game")';
const el=id=>'document.getElementById("'+id+'")';
await browser(gpu,async({call,script,errors})=>{
    for (const n of ['Page','Runtime','Log']) await call(n+'.enable');
    const check=async(condition,timeout=30000)=>{
        const end=Date.now()+timeout;
        while (Date.now()<end) {
            await wait(50);
            assert.deepEqual(errors,[]);
            const ok=await script('!!('+canvas+' && ('+condition+'))');
            if (ok) return;
            if (await script(canvas+'?.dataset.state==="error"')) throw Error(await script("document.body.innerText"));
        }
        throw Error(condition+' '+JSON.stringify(await script('({...'+canvas+'?.dataset})')));
    };
    const state=()=>script('({...'+canvas+'.dataset})');
    const key=async code=>{
        for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,code,key:code});
    };
    const pixels=ids=>softwareLayers(script,ids);
    const play=async(url,n,paused=false)=>{
        const opts='?demo=1&lang=en&width=256&rays=128&aa=taa&fx=1&stride=1&no-audio=1&workers='+n+
            (paused?'&ticks=120&break=step%3Atick%3D%3D5':'&ticks=7&watch=step')+'&renderer=software';
        await call('Page.navigate',{url:url+opts});
        await check('location.href==='+JSON.stringify(url+opts)+' && '+(paused?
            canvas+'.dataset.ticks==="5" && '+el('freeze')+'.getAttribute("aria-pressed")==="true"':
            canvas+'.dataset.state==="complete"'));
        const d=await state();
        console.log('Wasm',d.workers,'workers',d.workerPasses || 0,'passes',d.workerFallback || '');
        assert.equal(d.renderer,'wasm-rt');
        assert(+d.assetBlocks>0 && +d.assetBytes>192*1024);
        assert.equal(+d.scriptTick,paused?5:7);
        if (!paused) await checkRelease(call,script);
        return d;
    };
    const photograph=async(parallel)=>{
        await script(el('samples')+'.value="1"');
        await key('F8');
        await check(el('studio')+'.open && !'+el('download')+'.disabled && '+el('meter')+'.value===1000');
        const d=await state();
        if (parallel) assert.ok(+d.photoPasses>0,d);
        assert.equal(+d.ticks,5);
        const image=await pixels(['exposure']);
        assert.ok(image[0][0]>20);
        console.log('Exposure',d.workers,'workers',d.photoPasses||0,'passes',image[0][1]);
        if (parallel) {
            await script(el('samples')+'.value="16";'+el('expose')+'.click()');
            await check('+'+canvas+'.dataset.photoPasses>'+d.photoPasses);
        }
        await key('Escape');
        await check('!'+el('studio')+'.open');
        await key('F7');
        await check('+'+canvas+'.dataset.ticks===6');
        await key('F6');
        await check('+'+canvas+'.dataset.ticks>6');
        return image;
    };
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+watchResources.toString()+')()'});
    let reference;
    for (const n of [1,2,4]) {
        const d=await play(base,n);
        assert.equal(+d.workers,n);
        if (n>1) assert.equal(+d.workerPasses,+d.frames);
        const frame=await pixels(['world','tenon-game']);
        assert.ok(frame[0][0]>20);
        reference??=frame;
        assert.deepEqual(frame,reference);
    }
    console.log('Frame RGBA',reference);
    await play(base,1,true);
    const photo=await photograph(false);
    await play(base,4,true);
    assert.deepEqual(await photograph(true),photo);
    for (const file of [plain,pathToFileURL(offline).href]) {
        const d=await play(file,4);
        assert.equal(+d.workers,1);
        if (file===plain) assert.equal(d.workerFallback,'isolation');
        assert.deepEqual(await pixels(['world','tenon-game']),reference);
    }
    const feature=await call('Page.addScriptToEvaluateOnNewDocument',{
        source:'WebAssembly.validate=()=>false'});
    const legacy=await play(base,4);
    assert.equal(legacy.workerFallback,'simd');
    assert.equal(+legacy.workers,1);
    assert.equal(await script("performance.getEntriesByType('resource').some(e=>e.name.endsWith('game.parallel.wasm'))"),false);
    assert.deepEqual(await pixels(['world','tenon-game']),reference);
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:feature.identifier});
    const hook=await call('Page.addScriptToEvaluateOnNewDocument',{
        source:"window.Worker=class { constructor(){throw Error('workers disabled by host')} }"});
    const disabled=await play(base,3);
    assert.equal(disabled.workerFallback,'startup');
    assert.equal(+disabled.workers,1);
    assert.deepEqual(await pixels(['world','tenon-game']),reference);
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:hook.identifier});
    if (gpu) {
        await call('Page.navigate',{url:base+'?width=192&rays=96&fx=0&ticks=2&demo=1&workers=4&renderer=gpu'});
        await check(canvas+'.dataset.state==="complete"',100000);
        const d=await state();
        assert.equal(+d.workers,4);
        assert.equal(d.renderer,'webgpu');
        assert.equal(+d.completed,+d.frames);
        assert.ok(!d.workerPasses);
        const freed=await checkRelease(call,script);
        assert.ok(freed.count>0 && freed.live===0);
        console.log('WebGPU with shared memory',d.completed,'completed frames');
    }
});
