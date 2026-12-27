import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export async function meridian({script,call,load,result,capture,expected,ticks,gpu,output}) {
    await load(1280,800,'?width=640&lang=zh&ticks=2',null);
    const view = await result();
    assert.equal(view.renderer, gpu ? 'webgl2' : 'software');
    assert.match(view.result,/0\/3 seals/);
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
    await load(1024,720,'?width=480&demo=1&record=1&stride=120&ticks='+ticks);
    const finish = await result();
    assert.equal(+finish.ticks,ticks);
    assert.equal(finish.result,expected);
    const tape = await script('localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith("replay.tnr")))');
    assert.ok(tape?.startsWith('TENON '));
    if (process.env.TENON_TEST_TAPE) assert.equal(tape,fs.readFileSync(process.env.TENON_TEST_TAPE,'utf8'));
    await capture('finish');
    await load(390,844,'?width=320&replay=1&stride=120&ticks='+ticks,1);
    assert.equal((await result()).result,expected);
    assert.equal(await script('document.querySelector("canvas").dataset.effects'),'1');
    assert.equal(await script('document.documentElement.scrollWidth'),390);
    await capture('phone');
}
