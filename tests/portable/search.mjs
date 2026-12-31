import assert from 'node:assert/strict';

export async function search({script,call,load,result,capture,read,gpu}) {
    /** IME focus is owned by the simulation. A browser animation callback
     * can run without consuming any input when both GPU slots are busy. */
    const frame = () => script(`new Promise(resolve => {
        const state=document.querySelector('canvas').dataset;
        const tick=state.ticks;
        const poll=()=>state.ticks!==tick || state.state!=='running'
            ? resolve() : requestAnimationFrame(poll);
        requestAnimationFrame(poll);
    })`);
    const focused = () => script('document.activeElement.id === "tenon-input"');
    /** Key and pointer edges may be queued in separate simulation updates,
     * particularly while a submitted frame is still being displayed. */
    async function focus(expected, reason) {
        for (let i=0;i<5;++i) {
            if (await focused()===expected) return;
            await frame();
        }
        const state=await script('[document.activeElement.id,document.querySelector("canvas").dataset.ticks]');
        assert.equal(await focused(),expected,reason+' (focus, tick) '+JSON.stringify(state));
    }
    const key = async (code, modifiers=0) => {
        for (const type of ['keyDown','keyUp'])
            await call('Input.dispatchKeyEvent',{type,code,key:code,modifiers});
        await frame();
    };
    const clip = type => script('(' + (type => {
        const data = new DataTransfer();
        if (type === 'paste') data.setData('text/plain','RiVeR');
        const event = new ClipboardEvent(type,{clipboardData:data,cancelable:true});
        document.activeElement.dispatchEvent(event);
        return data.getData('text/plain');
    }).toString() + ')("'+type+'")');

    const budget=gpu?56:96;
    await load(1060,690,'?width='+(gpu?320:512)+'&ticks='+budget+'&record=1&save=0&rays=112');
    await key('F2');
    await focus(true,'F2');
    await capture(gpu?'gpu-search':'search');
    await call('Input.insertText',{text:'wasd 李🌊'});
    await frame();
    await key('KeyA',2);
    assert.equal(await clip('copy'),'wasd 李🌊');
    assert.equal(await clip('cut'),'wasd 李🌊');
    await frame();
    await key('KeyZ',2);
    assert.equal(await clip('copy'),'wasd 李🌊');
    await clip('paste');
    await frame();
    await key('ArrowLeft',8);
    assert.equal(await clip('copy'),'R');
    await key('KeyA',2);
    assert.equal(await clip('copy'),'RiVeR');
    await key('Escape');
    await frame();
    await focus(false,'Escape');

    const rect=await script('document.querySelector("canvas").getBoundingClientRect().toJSON()');
    for (const type of ['mousePressed','mouseReleased'])
        await call('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,
            x:rect.x+rect.width*310/480,y:rect.y+rect.height*25/270});
    await frame();
    await focus(true,'search button');
    await call('Input.imeSetComposition',{text:'qi zhi',selectionStart:6,selectionEnd:6});
    await frame();
    await capture(gpu?'gpu-preedit':'preedit');
    await call('Input.insertText',{text:'旗帜'});
    await frame();
    await key('KeyA',2);
    assert.equal(await clip('copy'),'旗帜');
    await capture(gpu?'gpu-selected':'selected');
    await key('Enter');
    await frame();
    await focus(false,'pick result');
    const live=await result();
    assert.match(live.result,/wind .* 6 \/ 9$/);
    const tape=await read();
    assert.doesNotMatch(tape,/wasd|李|旗帜|qi zhi|RiVeR/);
    const events=tape.trim().split('\n').filter(x=>/^\d+$/.test(x)).map(x=>+x%256).filter(Boolean);
    assert.deepEqual(events,[89,90,89,96]);
    await load(840,580,'?replay=1&ticks='+budget+'&stride=6&width=320&rays=112&lang=en');
    assert.ok(!await focused());
    assert.equal((await result()).result,live.result);
    console.log('IME, clipboard and replay',events);
}
