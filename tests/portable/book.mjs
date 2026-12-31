import assert from 'node:assert/strict';
import fs from 'node:fs';
import {search} from './search.mjs';
import {lifetime} from './lifetime.mjs';

export async function book({script,call,load,result,capture,expected,ticks,gpu}) {
    const read = () => script('localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith("replay.tnr")))');
    await load(960,640,'?demo=1&record=1&width=384&rays=192&ticks='+ticks+'&stride=90');
    const demo = await result();
    assert.equal(demo.result,expected);
    assert.equal(+demo.frames,18);
    assert.equal(+demo.ticks,ticks);
    assert.equal(demo.renderer,gpu?'webgpu':'wasm-rt');
    const tape = await read();
    if (process.env.TENON_TEST_TAPE) assert.equal(tape,fs.readFileSync(process.env.TENON_TEST_TAPE,'utf8'));
    console.log('Showcase', demo);
    await capture(gpu?'gpu-tour':'tour');

    /** Exercise scene switching, seek, speed, weather and resuming playback
     * through the exported player's real key and pointer event handlers. */
    await load(920,620,'?width=384&rays=112&lang=en&ticks=40&record=1&save=0',1);
    const labels = await script('Array.from(document.querySelectorAll(".touch button"),b=>b.title)');
    assert.deepEqual(labels,['Previous scene','Next scene','Zoom out','Zoom in','Change weather','Play or pause']);
    assert.match(await script('document.querySelector(".hints").textContent'),/Zoom/);
    const rect = await script('document.querySelector("canvas").getBoundingClientRect().toJSON()');
    const frame = () => script('new Promise(requestAnimationFrame)');
    const press = async code => {
        for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,code});
        await frame();
    };
    const click = async (x,y) => {
        for (const type of ['mousePressed','mouseReleased'])
            await call('Input.dispatchMouseEvent',{type, button:'left',clickCount:1,
                x:rect.x+rect.width*x/480, y:rect.y+rect.height*y/270});
        await frame();
    };
    await press('KeyD');
    await press('KeyK');
    await click(355,24);
    await click(389,241);
    await click(234,241);
    await press('KeyP');
    const live = await result();
    assert.match(live.result,/river .* 2 \/ 9$/);
    const rows = (await read()).trim().split('\n');
    const header = rows.shift();
    if (header==='TENON 4 60') rows.shift();
    else assert.equal(header,'TENON 3 60');
    const events = rows.map(line=>Number(line)%256);
    assert.ok(events.includes(82) && events.includes(88) && events.includes(85) && events.some(e=>e>=158 && e<=162),events);
    const bits = rows.map(line=>Math.floor(Number(line)/256/65025)%256);
    assert.ok(bits.some(x=>x&4) && bits.some(x=>x&32),bits);
    await capture(gpu?'gpu-controls':'controls');
    await load(400,710,'?width=256&rays=112&replay=1&ticks=40&stride=8',1);
    assert.equal((await result()).result,live.result);
    assert.equal(await script('document.documentElement.scrollWidth'),400);
    await capture(gpu?'gpu-phone':'phone');
    await search({script,call,load,result,capture,read,gpu});
    if (!gpu) await lifetime({script,call,load,result});
}
