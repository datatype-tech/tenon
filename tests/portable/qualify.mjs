import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

export async function checkDevices({call,script,load,snapshot=()=>{},save=()=>{}}) {
    await load(390,844,'?qualify=1&build=checks-a&width=320&rays=128&renderer=software&fx=1');
    const until=async (code,delay=15)=>{
        const end=Date.now()+delay*1000;
        while (!(await script(code))) {
            if(Date.now()>end) throw Error(code);
            await wait(80);
        }
    };
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    assert.equal(await script('!!document.getElementById("qa-open") && !document.getElementById("qa-box").open'),true);
    const {x,y}=await script('(()=>{const a=document.getElementById("tenon-game").getBoundingClientRect();'+
        'return {x:a.x+a.width*.48,y:a.y+a.height*.4}})()');
    for(const [type,dx] of [['touchStart',0],['touchMove',48],['touchMove',68],['touchEnd',0]]) {
        await call('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+dx,y}]});
        await wait(100);
    }
    await script('document.getElementById("qa-open").click()');
    await until('document.getElementById("qa-box").open');
    await until('document.querySelector("[data-check=touch] span").textContent.includes("68 px")');
    const automated=await script('navigator.webdriver');
    assert.equal(await script('document.querySelector("[data-check=webgpu] button").disabled'),true);
    if (automated) assert.equal(await script('document.querySelectorAll("#qa-table button:disabled").length'),5);
    await snapshot('mobile');
    await call('Emulation.setDeviceMetricsOverride',{width:824,height:380,deviceScaleFactor:2,mobile:true});
    await until('document.getElementById("qa-box").scrollHeight>document.getElementById("qa-box").clientHeight');
    assert.equal(await script('document.body.scrollWidth<=innerWidth'),true);
    await script('document.getElementById("qa-play").click()');
    await until('!document.getElementById("qa-play").disabled');
    const note=await script('document.getElementById("qa-notice").textContent');
    assert.ok(note.length);
    await script('window.realCreate=URL.createObjectURL;window.realClick=HTMLAnchorElement.prototype.click;'+
        'URL.createObjectURL=blob=>{window.record=blob;return "blob:local"};'+
        'HTMLAnchorElement.prototype.click=()=>{};document.getElementById("qa-save").click()');
    const record=JSON.parse(await script('window.record.text()'));
    assert.equal(record.tests.length,5);
    assert.equal(record.tests.find(t=>t.id==='touch').metrics.distance,68);
    assert.equal(record.tests.find(t=>t.id==='touch').metrics.ready,true);
    assert.ok(record.tests.every(t=>t.status==='blocked'));
    assert.ok(record.tests.every(t=>t.metrics.automated===automated));
    await save(record);
    await script('document.querySelector("[data-check=audio] button:last-child").click();'+
        'document.getElementById("qa-save").click()');
    assert.equal(JSON.parse(await script('window.record.text()')).tests.find(t=>t.id==='audio').status,'fail');
    await script('URL.createObjectURL=window.realCreate;HTMLAnchorElement.prototype.click=window.realClick;'+
        'document.getElementById("qa-close").click()');
    assert.equal(await script('document.getElementById("qa-box").open'),false);
}
