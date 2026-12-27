import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

export async function inspection({load,call,script,capture}) {
    await load(1080,740,'?width=320&height=180&no-hud=1&debug=1&no-audio=1&view=normal&rays=160&ticks=180',1);
    const key = async code=>{
        for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,code,key:code});
    };
    const state = ()=>script('({...document.querySelector("canvas").dataset})');
    const click = id=>script('document.getElementById("'+id+'").click()');
    await key('F6');
    const before = await state();
    assert.equal(before.view,'normal');
    assert.ok(await script('document.getElementById("counters").textContent').then(t=>
        t.includes('Frame '+before.frames+'   Tick '+before.ticks)));
    assert.equal(before.state,'running');
    const rect=await script('document.querySelector("#tenon-game").getBoundingClientRect().toJSON()');
    await click('tenon-pick');
    for (const type of ['mousePressed','mouseReleased'])
        await call('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,
            x:rect.x+rect.width*160.5/320,y:rect.y+rect.height*90.5/180});
    assert.ok(await script('document.querySelector("#tenon-hit").textContent.includes("RGB")'));
    assert.equal((await state()).ticks,before.ticks);
    assert.ok(await script('!document.getElementById("tenon-mark").hidden'));
    assert.ok(await script('document.getElementById("tenon-hit").getBoundingClientRect().top>='+
        'document.getElementById("tenon-pick").getBoundingClientRect().bottom'));
    const exported = ()=>script(`(async () => {
        let file;
        const make=URL.createObjectURL, click=HTMLAnchorElement.prototype.click;
        URL.createObjectURL=blob=>{ file=blob; return make(blob); };
        HTMLAnchorElement.prototype.click=()=>{};
        document.getElementById('trace').click();
        URL.createObjectURL=make;
        HTMLAnchorElement.prototype.click=click;
        return JSON.parse(await file.text());
    })()`);
    const trace = await exported(), hit = trace.probe;
    const scene = trace.samples.at(-1).scene;
    assert.ok(scene.triangles>0 && scene.nodes>0 && scene.view==='normal');
    assert.deepEqual([hit.x,hit.y,hit.view,hit.frame,hit.tick],[160,90,'normal',+before.frames,+before.ticks]);
    assert.ok(hit.hit && hit.material>=0 && hit.triangle>=0 && hit.triangle<scene.triangles);
    assert.equal(hit.object,3);
    assert.equal(hit.opacity,1);
    assert.equal(hit.ao,1);
    assert.deepEqual(hit.emission,[0,0,0]);
    assert.deepEqual(hit.uv1,[0,0]);
    assert.ok(Math.abs(hit.uv0[0]+.136922)<.001 && Math.abs(hit.uv0[1]+.058703)<.001);
    assert.ok(hit.depth>0 && Math.abs(Math.hypot(...hit.normal)-1)<.0001);
    assert.ok([...hit.position,...hit.albedo,hit.roughness,hit.metallic].every(Number.isFinite));
    const settled = async frames=>{
        for(let i=0;i<900;i++) {
            const d = await state();
            if (+d.frames>=frames && +(d.completed||0)>=+(d.submitted||0)) return d;
            await wait(50);
        }
        throw new Error('Probe did not settle');
    };
    await settled(+before.frames);
    if (capture) await capture('probe-normal');
    await key('F9');
    await key('F7');
    const after=await settled(+before.frames+1);
    assert.equal(after.view,'depth');
    assert.ok(await script('document.getElementById("tenon-mark").hidden'));
    assert.equal(+after.ticks,+before.ticks+1);
    assert.equal(+after.coverage,1);
    const changed=await exported();
    assert.equal(changed.samples.at(-1).scene.view,'depth');
    assert.deepEqual(changed.probe,hit);
    console.log('Frozen pixel',hit,'scene',scene);
    if (capture) await capture('probe-depth');
    await script(`(() => {
        const menu = document.getElementById('tenon-channel');
        menu.value = 'objects';
        menu.dispatchEvent(new Event('change'));
    })()`);
    await key('F7');
    const objects=await settled(+after.frames+1);
    assert.equal(objects.view,'objects');
    const color=await script(`(() => {
        const ctx=new OffscreenCanvas(320,180).getContext('2d');
        ctx.drawImage(document.getElementById('world'),0,0);
        return Array.from(ctx.getImageData(160,90,1,1).data);
    })()`);
    assert.deepEqual(color,[241,233,221,255]);
}
