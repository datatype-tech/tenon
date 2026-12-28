import {browser} from '../portable/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const [page,output]=process.argv.slice(2);
await browser(false,async({script,call,errors})=>{
    for (const name of ['Page','Log','Runtime','Network']) await call(name+'.enable');
    await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
    await size(1420,960);
    await call('Page.navigate',{url:pathToFileURL(page).href});
    for(let i=0;i<200;i++){
        await wait(30);
        if(await script('document.body?.dataset.ready')) break;
        assert.deepEqual(errors,[]);
    }
    const query=s=>'document.querySelector('+JSON.stringify(s)+')';
    const click=sel=>script(query(sel)+'.click()');
    const text=sel=>script(query(sel)+'.textContent');
    const fill=(sel,v,event='change')=>script('(()=>{const q='+query(sel)+';q.value='+JSON.stringify(v)+
        ';q.dispatchEvent(new Event('+JSON.stringify(event)+'));})()');
    assert.equal(await text('#playing'),'Idle');
    assert.equal(await script('document.querySelectorAll("#pose circle").length'),52);
    await fill('#signals input',0.89,'input');
    for(let i=0;i<100 && await text('#playing')!=='Run';i++) await wait(20);
    assert.equal(await text('#playing'),'Run');
    await click('#pause');
    await click('#signals button');
    assert.equal(await text('#playing'),'Jump');
    await click('#reset');
    const rect=await script(query('#nodes > g rect')+'.getBoundingClientRect().toJSON()');
    const x=rect.x+20,y=rect.y+20;
    for(const [type,d] of [['mousePressed',0],['mouseMoved',40],['mouseReleased',40]])
        await call('Input.dispatchMouseEvent',{type,x:x+d,y,button:'left',clickCount:1});
    assert.ok(await script(query('#nodes > g rect')+'.getBoundingClientRect().x')>rect.x+15);
    await click('#undo');
    await click('#add');
    await fill('[name=name]','Idle');
    assert.match(await text('#message'),/重复/);
    await fill('[name=name]','敬礼');
    await fill('[name=clip]','Salute');
    await fill('[name=speed]',1.35);
    await click('#preview');
    assert.equal(await text('#playing'),'敬礼');
    await click('#connect');
    await fill('[name=fade]',0.24);
    await click('#earlier');
    await click('#undo');
    await click('#remove');
    await click('#undo');
    await click('#redo');
    await click('#undo');
    for(const [w,h] of [[390,844],[768,1024]]) {
        await size(w,h);
        assert.equal(await script('document.documentElement.scrollWidth-document.documentElement.clientWidth'),0);
    }
    const data=await script('(async()=>{let blob;URL.createObjectURL=x=>{blob=x;return "about:blank"};'+
        'HTMLAnchorElement.prototype.click=()=>{};document.getElementById("save").click();return blob.text()})()');
    fs.writeFileSync(output,data);
    await script('(()=>{const el=document.getElementById("file"),d=new DataTransfer();'+
        'd.items.add(new File(["{}"],"bad.tnam"));el.files=d.files;el.dispatchEvent(new Event("change"))})()');
    await wait(100);
    assert.equal(await script('document.querySelectorAll("#nodes > g").length'),5);
    assert.ok(await script(query('#message')+'.classList.contains("error")'));
});
