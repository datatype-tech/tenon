import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {browser} from '../portable/chrome.mjs';

const [file,shots]=process.argv.slice(2);
await browser(false,async({call,script,errors})=>{
    await call('Page.enable');
    await call('Runtime.enable');
    const screen=async(label,width,height)=>{
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
        await wait(140);
        assert.equal(await script('document.documentElement.scrollWidth'),width);
        assert.ok(await script('document.querySelector("section").scrollWidth<=document.querySelector("section").clientWidth'));
        if(shots){
            const shot=await call('Page.captureScreenshot',{format:'png'});
            fs.writeFileSync(shots+'-'+label+'.png',Buffer.from(shot.data,'base64'));
        }
    };
    await call('Page.navigate',{url:pathToFileURL(file).href});
    for(let i=0;i<100&&!await script('!!document.querySelector(".zone")');i++) await wait(40);
    assert.deepEqual(errors,[]);
    const picks='[...document.querySelectorAll(".route select")].map(s=>s.selectedIndex)';
    assert.deepEqual(await script(picks),[0,1]);
    assert.equal(await script('document.querySelectorAll(".regionStats b").length'),4);
    await screen('desktop',1290,840);
    await screen('phone',390,850);
    await screen('small',320,720);
    await script('document.querySelector(".route button").click()');
    assert.deepEqual(await script(picks),[1,0]);
    assert.ok(await script('document.querySelectorAll(".layerList button").length>1'));
    if(!shots){
        assert.match(await script('document.querySelector("#regionMap p").textContent'),/新增 0 块/);
        assert.match(await script('document.querySelector(".layerList").textContent'),/Middle重叠/);
        assert.match(await script('document.querySelector(".layerList").textContent'),/Left进入/);
    }
    await script('document.querySelector(".layerList button").click()');
    assert.ok(await script('document.querySelector("#regionMap").hidden'));
    await script('document.querySelector("#back").click()');
    assert.ok(await script('!document.querySelector("#regionMap").hidden'));
    assert.deepEqual(errors,[]);
});
