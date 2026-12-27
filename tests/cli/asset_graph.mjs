import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {browser} from '../portable/chrome.mjs';

const [file,shots]=process.argv.slice(2);
await browser(false,async({call,script,errors})=>{
    await call('Page.enable');
    await call('Runtime.enable');
    const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
    async function check(label,width,height){
        await size(width,height);await wait(140);
        assert.equal(await script('document.documentElement.scrollWidth'),width);
        if(shots){
            const shot=await call('Page.captureScreenshot',{format:'png'});
            fs.writeFileSync(shots+'-'+label+'.png',Buffer.from(shot.data,'base64'));
        }
    }
    await size(1340,860);
    await call('Page.navigate',{url:pathToFileURL(file).href});
    for(let i=0;i<100&&!await script('document.querySelector(".asset")!==null');i++) await wait(50);
    assert.deepEqual(errors,[]);
    assert.ok(await script('document.querySelectorAll(".asset").length>1'));
    await check('overview',1340,860);
    const find=shots?'marble_bust_01.gltf':'Model.gltf';
    const focus=await script('(()=>{ const q=document.querySelector("#q");q.value='+JSON.stringify(find)+
        ';q.dispatchEvent(new Event("input"));document.querySelector(".asset").click();return document.querySelector("#file").textContent;})()');
    assert.equal(focus,find);
    assert.ok(await script('document.querySelectorAll("#in button").length>=1'));
    await script('document.getElementById("q").value="";document.getElementById("q").dispatchEvent(new Event("input"))');
    await check('dependencies',1340,860);
    await check('phone',390,844);
    await script('document.querySelector("#out button").click()');
    assert.notEqual(await script('document.querySelector("#file").textContent'),find);
    await script('document.querySelector("#back").click()');
    assert.equal(await script('document.querySelector("#file").textContent'),find);
    assert.equal(await script('typeof globalThis.injected'), 'undefined');
    await script('document.querySelector("#unused").click()');
    if(!shots) assert.ok((await script('document.querySelector("#list").textContent')).includes("free.png"));
});
