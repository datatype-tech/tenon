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
        // Capture Chrome's composite. An overlay can look healthy even
        // when a failed atlas upload has blackened the world underneath.
        const clip = await script('(() => {const {x,y,width,height}=document.querySelector("canvas").getBoundingClientRect(); return {x,y,width,height,scale:1};})()');
        const shot = await call('Page.captureScreenshot', {format:'png', clip});
        fs.writeFileSync(path.join(output, 'atrium.png'), Buffer.from(shot.data,'base64'));
        await capture('start');
    }
    // A real-time high-effects game defaults to TAA. Fixed captures above
    // still take the same exact samples independent of the presentation rate.
    await load(720,540,'?width=192&rays=96&renderer=software&no-audio=1&save=0',null);
    assert.equal(await script('document.querySelector("canvas").dataset.aa'),'taa');
    await load(1024,720,'?width=480&rays=240&demo=1&record=1&stride=120&ticks='+ticks);
    const finish = await result();
    assert.equal(+finish.ticks,ticks);
    assert.equal(finish.result,expected);
    const tape = await script('localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith("replay.tnr")))');
    assert.ok(tape?.startsWith('TENON '));
    if (process.env.TENON_TEST_TAPE) assert.equal(tape,fs.readFileSync(process.env.TENON_TEST_TAPE,'utf8'));
    await capture('finish');
    await load(390,844,'?width=320&rays=160&replay=1&stride=120&ticks='+ticks,1);
    assert.equal((await result()).result,expected);
    assert.equal(await script('document.querySelector("canvas").dataset.effects'),'1');
    assert.equal(await script('document.documentElement.scrollWidth'),390);
    await capture('phone');
    await landscape({call,script});
    await photograph({script,call,load,output});
}

async function landscape({call,script}) {
    // The game owns the score and health display at the top of the canvas.
    // Both the button strip and its popovers must fit on a short screen.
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

async function photograph({script,call,load,output}) {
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
    await load(900,640,'?width=192&rays=96&debug=1&no-audio=1&lang=en&save=0&ticks=180');
    await key('F6');
    const before = await tick();
    await script(el('samples')+'.value="1"');
    await key('F8');
    assert.ok(await script(el('studio')+'.open'));
    await done();
    const src = await script(el('exposure')+'.toDataURL()');
    assert.ok(src.startsWith('data:image/png;base64,') && src.length>8000);
    if (output) fs.writeFileSync(path.join(output,'photo-web.png'),Buffer.from(src.split(',')[1],'base64'));
    const point = await script('(()=>{const r='+el('exposure')+'.getBoundingClientRect();'+
        'return {x:r.x+r.width*.48,y:r.y+r.height*.38};})()');
    for (const type of ['mousePressed','mouseReleased'])
        await call('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
    assert.ok(!await script(el('target')+'.hidden'));
    await script(el('ev')+'.value="+1";'+el('expose')+'.click()');
    await done();
    assert.notEqual(await script(el('exposure')+'.toDataURL()'),src);
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    assert.ok(await script(el('studio')+'.scrollWidth==='+el('studio')+'.clientWidth'));
    await script(el('expose')+'.click()');
    await key('F8'); // cancel before the third image has finished
    assert.ok(!await script(el('studio')+'.open'));
    assert.equal(await tick(),before);
    await key('F7');
    for (let i=0; i<800 && await tick()===before; ++i) await wait(50);
    assert.equal(await tick(),before+1);
}
