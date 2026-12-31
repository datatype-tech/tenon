import {photograph} from './photography.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export async function meridian({script,call,load,result,capture,expected,ticks,gpu,output}) {
    await load(1280,800,'?width=640&lang=zh&ticks=2',null);
    const view = await result();
    assert.equal(view.renderer, gpu ? 'webgpu' : 'wasm-rt');
    assert.match(view.result,/0\/3 seals/);
    assert.equal(view.anisotropy,'4');
    assert.equal(view.aa,'off');
    assert.equal(await script('document.querySelector("canvas").dataset.effects'),'2');
    await script('document.getElementById("options").click()');
    assert.equal(await script('document.getElementById("display").elements.fx.value'),'2');
    await script('document.getElementById("options").click()');
    assert.equal(await script('document.querySelector("h1").textContent'), 'Meridian');
    if (output) {
        /** Capture Chrome's composite. An overlay can look healthy even
         * when a failed atlas upload has blackened the world underneath. */
        const clip = await script('(() => {const {x,y,width,height}=document.querySelector("canvas").getBoundingClientRect(); return {x,y,width,height,scale:1};})()');
        const shot = await call('Page.captureScreenshot', {format:'png', clip});
        fs.writeFileSync(path.join(output, 'atrium.png'), Buffer.from(shot.data,'base64'));
        await capture('start');
    }
    await controller({call,script,load,result});
    await wall({script,call,load,result,gpu});
    /** A real-time high-effects game defaults to TAA. Fixed captures above
     * still take the same exact samples independent of the presentation rate. */
    await load(720,540,'?width=192&rays=96&renderer=software&no-audio=1&save=0',null);
    assert.equal(await script('document.querySelector("canvas").dataset.aa'),'taa');
    /** Attract mode must finish without entering the real player's leaderboard. */
    const findScore='Object.keys(localStorage).find(k=>k.endsWith("meridian.json"))';
    assert.equal(await script(findScore),undefined);
    await load(720,540,'?width=192&rays=96&renderer=software&demo=1&no-audio=1&stride=120&ticks='+ticks);
    assert.equal((await result()).result,expected);
    assert.equal(await script(findScore),undefined);
    await load(1024,720,'?width=480&rays=240&demo=1&record=1&save=1&stride=120&ticks='+ticks);
    const finish = await result();
    assert.equal(+finish.ticks,ticks);
    assert.equal(finish.result,expected);
    const key=await script(findScore);
    assert.ok(key);
    const score=await script('JSON.parse(localStorage.getItem('+JSON.stringify(key)+'))');
    assert.deepEqual(score,{version:1,data:{best:519}});
    const tape = await script('localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith("replay.tnr")))');
    assert.ok(tape?.startsWith('TENON '));
    if (process.env.TENON_TEST_TAPE) assert.equal(tape,fs.readFileSync(process.env.TENON_TEST_TAPE,'utf8'));
    await capture('finish');
    /** A faster replay must leave a slower human record intact. */
    const prior=JSON.stringify({version:1,data:{best:650}});
    await script('localStorage.setItem('+JSON.stringify(key)+','+JSON.stringify(prior)+')');
    await load(390,844,'?width=320&rays=160&replay=1&stride=120&ticks='+ticks,1);
    assert.equal((await result()).result,expected);
    assert.equal(await script('localStorage.getItem('+JSON.stringify(key)+')'),prior);
    assert.equal(await script('document.querySelector("canvas").dataset.effects'),'1');
    assert.equal(await script('document.documentElement.scrollWidth'),390);
    await capture('phone');
    await landscape({call,script});
    await photograph({script,call,load,output,gpu,watchResources});
}

/** This patch is in the out-of-focus shadow of a stone wall. Gathering
 * unfiltered neighbors for the lens brings back high-frequency dark specks. */
async function wall({script,call,load,result,gpu}) {
    const {identifier} = await call('Page.addScriptToEvaluateOnNewDocument',
        {source:'('+watchResources.toString()+')()'});
    await load(960,640,'?width=768&height=432&rays=192&no-audio=1&save=0&aa=taa&stride=1&ticks=4&debug=1',2);
    const d = await result();
    assert.equal(d.renderer,gpu?'webgpu':'wasm-rt');
    assert.equal(+d.coverage,4);
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier});
    const report = await checkRelease(call,script);
    assert.equal(report.count>0,gpu);
    assert.equal(report.live,0,'Compute buffers outlived the final presentation');
    const [mean,rms] = await script(`(() => {
        const ctx = new OffscreenCanvas(120,75).getContext('2d');
        ctx.drawImage(document.getElementById('world'),-48,-68);
        const p = ctx.getImageData(0,0,120,75).data;
        let s=0, e=0;
        for (let y=1;y<74;y++) for (let x=1;x<119;x++) {
            const i = (y*120+x)*4+1;
            s+=p[i];
            e+=(p[i]-(p[i-4]+p[i+4]+p[i-480]+p[i+480])*.25)**2;
        }
        return [s/(118*73),Math.sqrt(e/(118*73))];
    })()`);
    console.log(d.renderer,'defocused wall',mean,rms);
    assert.ok(mean>40 && mean<80 && rms>.1 && rms<.82);
}

/** Installed for one navigation only. A completed player still shows its
 * final pixels but should no longer retain the whole game or compute scene. */
export async function checkRelease(call,script) {
    const freed = () => script('window.releasedResources()');
    let report;
    for (let n=0;n<4;n++) {
        await call('HeapProfiler.collectGarbage');
        report = await freed();
        if (report.collected) break;
        await wait(40);
    }
    assert.equal(report.collected,true,'A finished game retained Wasm memory');
    return report;
}

export function watchResources() {
    const buffers = new Set();
    let count = 0, memory;
    for (const method of ['instantiate','instantiateStreaming']) {
        const original = WebAssembly[method];
        WebAssembly[method] = async function(...args) {
            const wasm = await original.apply(this,args);
            memory = new WeakRef((wasm.instance || wasm).exports.memory);
            return wasm;
        };
    }
    if (window.GPUDevice) {
        const create = GPUDevice.prototype.createBuffer, drop = GPUBuffer.prototype.destroy;
        GPUDevice.prototype.createBuffer = function(desc) {
            const buffer = create.call(this,desc);
            buffers.add(buffer);
            ++count;
            return buffer;
        };
        GPUBuffer.prototype.destroy = function() {
            buffers.delete(this);
            return drop.call(this);
        };
    }
    window.releasedResources = () => ({count,live:buffers.size,collected:!!memory && !memory.deref()});
}

async function landscape({call,script}) {
    /** The game owns the score and health display at the top of the canvas.
     * Both the button strip and its popovers must fit on a short screen. */
    for (const [width,height] of [[844,390],[640,360],[568,320]]) {
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
        assert.ok(await script(`(() => {
            const rect = q => document.querySelector(q).getBoundingClientRect();
            const nav = rect("nav"), world = rect("canvas"), pad = rect(".touch .primary");
            return world.width >= innerWidth * .72 && world.right <= nav.left &&
                nav.right <= innerWidth && nav.top >= 0 && nav.bottom <= pad.top;
        })()`));
        for (const [trigger,name] of [['tapes','library'],['options','display']]) {
            const click = () => script('document.getElementById("'+trigger+'").click()');
            await click();
            assert.ok(await script('(()=>{const r=document.getElementById("'+name+'").getBoundingClientRect();' +
                'return r.width>0 && r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight;})()'));
            await click();
        }
    }
}

async function controller({call,script,load,result}) {
    await call('Page.bringToFront');
    await call('Emulation.setFocusEmulationEnabled',{enabled:true});
    const {identifier} = await call('Page.addScriptToEvaluateOnNewDocument', {source:`
        globalThis.effectsLog=[];
        const testPad={
            id:'DualSense Wireless Controller',mapping:'standard',connected:true,
            axes:[0,0,0,0], buttons:[{pressed:true,value:1}],
            vibrationActuator:{playEffect(type,params){
                effectsLog.push([type,params.duration]); return Promise.resolve('complete');
            }}
        };
        Object.defineProperty(navigator,'getGamepads',{value:()=>[null,testPad]});
    `});
    try {
        /** Cross misses the unaligned first dial. One held press creates
         * one effect, and the same input in a recording is silent. */
        for (const flags of ['record=1','replay=1','rumble=0']) {
            await load(720,540,'?renderer=software&width=192&rays=96&ticks=3&no-audio=1&stride=1&'+flags,1);
            const end=await result();
            assert.equal(end.input,'playstation');
            assert.match(end.result,/3 ticks .*0\/3 seals/);
            assert.deepEqual(await script('effectsLog'),flags==='record=1'?[['dual-rumble',55]]:[]);
        }
    } finally {
        await call('Emulation.setFocusEmulationEnabled',{enabled:false});
        await call('Page.removeScriptToEvaluateOnNewDocument',{identifier});
    }
}
