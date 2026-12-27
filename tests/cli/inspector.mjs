import {browser} from '../portable/chrome.mjs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import fs from 'node:fs';

const [file,shots] = process.argv.slice(2);
await browser(false,async ({call,script,errors})=>{
    async function shot(name) {
        if (!shots) return;
        const result=await call('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(shots+'-'+name+'.png',Buffer.from(result.data,'base64'));
    }
    const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
    await call('Page.enable');
    await call('Runtime.enable');
    await size(1440,900);
    await call('Page.navigate',{url:pathToFileURL(file).href});
    let status;
    for(let i=0;i<250 && !status;i++) {
        await wait(40);
        status=await script('document.body?.dataset.state');
        assert.deepEqual(errors,[]);
    }
    assert.equal(status,'ready');
    const q=id=>'document.getElementById('+JSON.stringify(id)+')';
    const snap=await script('JSON.parse('+q('snapshot')+'.textContent)');
    const read=id=>script(q(id)+'.textContent');
    const pick=snap.pick;
    assert.ok(pick.objectId>0);
    assert.equal(await read('selection'),'ID '+pick.objectId);
    assert.ok((await read('details')).includes(pick.name));
    await shot('screen');
    for(let k=6;k>=0;k--) {
        await script(q('channels')+'.children['+k+'].click()');
        assert.equal(await script(q('buffer')+'.hidden'),k===0);
        if (k===2) await shot('normals');
    }
    await script(q('filter')+'.value="Game";'+q('filter')+'.dispatchEvent(new Event("input"))');
    await script(q('tree')+'.querySelector(".node button:last-child").click()');
    assert.equal(await read('selection'),'ID 0');
    const rect=await script(q('frame')+'.getBoundingClientRect().toJSON()');
    const x=rect.left+rect.width*(pick.x+.5)/snap.width, y=rect.top+rect.height*(pick.y+.5)/snap.height;
    for(const type of ['mousePressed','mouseReleased'])
        await call('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
    assert.equal(await read('selection'),'ID '+pick.objectId);
    assert.equal(await script(q('filter')+'.value'),'');
    await script(q('worst')+'.click()');
    await script(q('end')+'.click()');
    const last=await script(q('chart')+'.getAttribute("aria-valuemax")');
    assert.equal(await script(q('chart')+'.getAttribute("aria-valuenow")'),last);
    await size(390,844);
    await wait(100);
    assert.equal(await script('document.documentElement.scrollWidth'),390);
    await shot('phone');
});
