import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

/** Break inside a 16-tick batch, export both the trigger and the next
 * single step. The host clock must return the 13 ticks it did not run. */
export async function checkpoint({load,script,capture,result}) {
    await load(1060,680,'?demo=1&debug=1&ticks=40&stride=16&width=384&rays=144&break=lantern:tick%3E%3D19');
    const tick=()=>script('+document.querySelector("canvas").dataset.ticks');
    const click=id=>script('document.getElementById("'+id+'").click()');
    assert.equal(await tick(),19);
    assert.equal(await script('document.getElementById("freeze").getAttribute("aria-pressed")'),'true');
    assert.match(await script('document.getElementById("script-values").textContent'),/lantern.+19.+game.bid:[1-9]/);
    await wait(100);
    assert.equal(await tick(),19);
    const inFlight=()=>script('(()=>{const d=document.querySelector("canvas").dataset;'+
        'return d.renderer==="webgpu" && +(d.completed||0)<+d.submitted})()');
    for(let i=0;i<1500 && await inFlight();i++) await wait(50);
    assert.ok(!await inFlight(),'debugger displayed the scene before the GPU settled');
    await script('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    assert.ok(await script('document.getElementById("script-pending").hidden'));
    assert.equal(await script('document.getElementById("fps").textContent'),'已冻结');
    await capture('script');
    await click('frame');
    for (let i=0;i<500 && await tick()===19;i++) await wait(30);
    assert.equal(await tick(),20);
    const events=await script('(async()=>{let file;const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;'+
        'URL.createObjectURL=b=>{file=b;return "about:blank"};HTMLAnchorElement.prototype.click=()=>{};'+
        'document.getElementById("trace").click();URL.createObjectURL=create;HTMLAnchorElement.prototype.click=click;'+
        'return JSON.parse(await file.text()).scripts})()');
    assert.deepEqual(events.map(e=>[e.tick,e.break]),[[19,true],[20,false]]);
    assert.ok(events[1].values.height>events[0].values.height && events[0].values.x>0.5);
    await click('freeze');
    const end=await result();
    assert.equal(+end.ticks,40);
    assert.match(end.result,/First light \| 40 ticks/);
}

/** Use the real Asyncify pump, including a paused recording and a single step. */
export async function debug({load, script, call, capture, result}) {
    await checkpoint({load,script,capture,result});
    const key = async code => {
        for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,code});
    };
    const click = name => script('document.querySelector("#' + name + '").click()');
    const frames = () => script('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const ticks = () => script('+document.querySelector("canvas").dataset.ticks');
    await load(980,670,'?debug=1&lang=en&ticks=160&width=320&record=1&rays=96&stride=16');
    await key('F6');
    const tick = await ticks();
    await frames();
    assert.equal(await ticks(), tick);
    await key('F7');
    /** A queued GPU submission can outlive several browser repaint callbacks. */
    for (let i=0;i<800 && (await ticks())===tick;i++) await wait(50);
    await frames();
    assert.equal(await ticks(), tick+1);
    assert.match(await script('document.querySelector("#backend").textContent'),/320×180.*MiB/);
    const report = await script(`(async () => {
        let blob;
        const create = URL.createObjectURL;
        URL.createObjectURL = data => { blob = data; return create(data); };
        const click = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = () => {};
        document.querySelector('#trace').click();
        HTMLAnchorElement.prototype.click = click;
        URL.createObjectURL = create;
        return JSON.parse(await blob.text());
    })()`);
    assert.equal(report.samples.at(-1).tick, tick+1);
    assert.ok(report.samples.length >= 3 && report.samples.length <= 240);
    assert.ok(report.samples.every(s => s.bytes>0 && s.ms>=0 && s.cpu>=0 && s.renderer && s.deferred===0));
    await click('options');
    assert.equal(await script('document.querySelector("#display select[name=width]").value'),'320');
    const options = await script(`(() => {
        const f=document.querySelector('#display').elements;
        for (const [name,value] of Object.entries({aa:'taa',filter:'convex','filter-strength':'63',rays:'native'})) {
            f[name].value=value;
            f[name].dispatchEvent(new Event('input'));
        }
        return {...document.querySelector('canvas').dataset};
    })()`);
    assert.equal(options.aa,'taa');
    assert.equal(options.filter,'convex');
    assert.equal(options.strength,'63');
    assert.equal(options.rays,'320');
    await key('F4');
    await key('F5');
    assert.equal(await script('document.querySelector("canvas").dataset.aa'),'ssaa2');
    assert.equal(await script('document.querySelector("canvas").dataset.filter'),'vignette');
    await capture('inspector');
    await script(`(() => {
        const f=document.querySelector('#display').elements;
        f.aa.value='fxaa';
        f.rays.value='96';
        f.rays.dispatchEvent(new Event('input'));
    })()`);
    await key('Escape');
    assert.ok(await script('document.querySelector("#display").hidden'));
    await key('F3');
    assert.ok(await script('document.querySelector("#inspector").hidden'));
    const d = await result();
    assert.equal(+d.ticks,160);
    assert.equal(+d.frames,11);
    for (const [w,h] of [[320,560],[844,390]]) {
        await load(w,h,'?width=256&ticks=4&lang=zh');
        await result();
        await click('options');
        const size = await script(`(() => {
            const panel=document.querySelector('#display').getBoundingClientRect();
            const viewport=document.documentElement;
            return {panel:panel.toJSON(),width:innerWidth,height:innerHeight,
                scrollWidth:viewport.scrollWidth,scrollHeight:viewport.scrollHeight};
        })()`);
        const {panel}=size;
        assert.ok(panel.left>=0 && panel.top>=0 && panel.right<=size.width &&
            panel.bottom<=size.height && size.scrollWidth===size.width &&
            size.scrollHeight===size.height, JSON.stringify(size));
    }
    /** Interactive preferences persist per game. Fixed-tick captures above
     * must neither read nor modify these values. */
    await load(800,500,'?width=256&no-audio=1');
    await script(`(() => {
        const f=document.querySelector('#display').elements;
        f.aa.value='taa'; f.filter.value='convex'; f['filter-strength'].value=54;
        f.filter.dispatchEvent(new Event('input'));
    })()`);
    await load(800,500,'?width=256&no-audio=1');
    const saved=await script('({...document.querySelector("canvas").dataset})');
    assert.equal(saved.aa,'taa');
    assert.equal(saved.filter,'convex');
    assert.equal(saved.strength,'54');
    if (process.env.TENON_OFFLINE) {
        const url = pathToFileURL(process.env.TENON_OFFLINE);
        url.search = '?width=320&demo=1&ticks=120&stride=12&renderer=software';
        await call('Page.navigate',{url:String(url)});
        for (let i=0; i<160; ++i) {
            await new Promise(resolve=>setTimeout(resolve,50));
            if (await script('location.protocol==="file:" && document.querySelector("canvas")?.dataset.frames')) break;
        }
        const data = await result();
        assert.equal(data.result, 'First light | 120 ticks');
        assert.equal(+data.frames, 10);
        assert.ok(await script('location.protocol==="file:" && performance.getEntriesByType("resource").every(e => e.name.startsWith("data:"))'));
    }
}
