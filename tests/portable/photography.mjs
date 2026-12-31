import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export async function photograph({script,call,load,output,gpu,watchResources}) {
    const el = id => 'document.getElementById("' + id + '")';
    const tick = () => script('+document.querySelector("canvas").dataset.ticks');
    const key = async code => {
        for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,code,key:code});
    };
    const done = async () => {
        for (let i=0;i<300 && await script(el('download')+'.disabled');++i) await wait(100);
        assert.ok(await script(el('meter')+'.value===1000'));
        assert.ok(!await script(el('download')+'.disabled'));
    };
    const {identifier}=await call("Page.addScriptToEvaluateOnNewDocument",
        {source:"("+watchResources.toString()+")()"});
    await load(900,640,'?width=192&rays=96&debug=1&no-audio=1&lang=en&save=0&ticks=180');
    await call("Page.removeScriptToEvaluateOnNewDocument",{identifier});
    await key('F6');
    const before = await tick();
    await script(el('samples')+'.value="1"');
    await key('F8');
    assert.ok(await script(el('studio')+'.open'));
    await done();
    const data=await script('({...document.querySelector("#exposure").dataset})');
    assert.equal(data.renderer,gpu?'webgpu':'wasm-rt');
    assert.equal(await script(el('photo-path')+'.disabled'),!gpu);
    assert.equal(await script(el('photo-width')+'.disabled'),!gpu);
    if (gpu) assert.equal(data.bounces,'3');
    const memory=await script('releasedResources().live');
    const src = await script(el('exposure')+'.toDataURL()');
    assert.ok(src.startsWith('data:image/png;base64,') && src.length>8000);
    if (output) {
        fs.writeFileSync(path.join(output,'photo-web.png'),Buffer.from(src.split(',')[1],'base64'));
        fs.writeFileSync(path.join(output,'photo-tick.txt'),String(before));
    }
    const point = await script('(()=>{const r='+el('exposure')+'.getBoundingClientRect();'+
        'return {x:r.x+r.width*.48,y:r.y+r.height*.38};})()');
    for (const type of ['mousePressed','mouseReleased'])
        await call('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
    assert.ok(!await script(el('target')+'.hidden'));
    if (gpu) await script(el('photo-path')+'.value="1";'+el('photo-width')+'.value="384"');
    await script(el('ev')+'.value="+1";'+el('expose')+'.click()');
    await done();
    assert.notEqual(await script(el('exposure')+'.toDataURL()'),src);
    assert.deepEqual(await script('['+el('exposure')+'.width,'+el('exposure')+'.height]'),
        gpu ? [384,216] : [192,108]);
    if (gpu) {
        assert.equal(await script(el('exposure')+'.dataset.bounces'),'1');
        assert.equal(await script('releasedResources().live'),memory);
    }
    if (gpu) {
        const use = mode => script(el('photo-path')+'.value="'+mode+'";'+el('photo-path')+'.onchange()');
        await use('0');
        assert.ok(await script(el('photo-width')+'.disabled && '+el('photo-width')+'.value==="0"'));
        await use('3');
        assert.ok(!await script(el('photo-width')+'.disabled'));
    }
    for (const [width,height] of [[320,710],[390,844],[568,320],[640,360]]) {
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
        assert.ok(await script(el('studio')+'.scrollWidth==='+el('studio')+'.clientWidth'));
        assert.ok(await script('[...document.querySelectorAll("#lenses label")].every(l=>l.scrollWidth<=l.clientWidth)'));
    }
    await script(el('samples')+'.value="256"');
    await script(el('expose')+'.click()');
    if (gpu) {
        for (let i=0;i<150 && !await script(el('meter')+'.value');++i) await wait(100);
        assert.ok(await script(el('meter')+'.value>0 && '+el('meter')+'.value<1000'));
    }
    await key('F8'); /** cancel before the third image has finished */
    if (gpu) assert.equal(await script('releasedResources().live'),memory);
    assert.ok(!await script(el('studio')+'.open'));
    assert.equal(await tick(),before);
    await key('F7');
    for (let i=0; i<800 && await tick()===before; ++i) await wait(50);
    assert.equal(await tick(),before+1);
}
