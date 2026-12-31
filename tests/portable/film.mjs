import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {browser} from './chrome.mjs';

const [app,chrome] = process.argv.slice(2);
process.env.CHROME ||= chrome;
const root = mkdtempSync(join(tmpdir(),'tenon-film-'));
const run = args => execFileSync(app, args, {cwd:root, timeout:60000});
const w = 72, h = 41;
try {
    for (const spp of [4,16]) {
        run(['render','--backend','cpu','--headless','--quality','photo','--spp',String(spp),
            '--width',String(w),'--height',String(h),'--save-film',spp+'.exr','-o',spp+'.png']);
    }
    run(['film','4.exr','--review','--pixels','--reference','16.exr','--label','旧街',
        '--add','16.exr','--label','</script><b>夜雨</b>','-o','test.html']);
    run(['film','4.png','--review','--pixels','--reference','16.png','--tolerance','255',
        '--max-changed','0','--add','16.png','--reference','16.png','-o','test-png.html']);
    await browser(false,async({call,script,errors})=>{
        await call('Runtime.enable');
        await call('Page.enable');
        const size = (width,height) => call('Emulation.setDeviceMetricsOverride',
            {width,height,mobile:true,deviceScaleFactor:1});
        await size(385,826);
        await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:3});
        await call('Page.navigate',{url:pathToFileURL(join(root,'test.html')).href});
        async function until(test) {
            for (let i=0;i<100;i++) {
                if (await script(test)) return;
                await wait(50);
            }
            throw Error('Timeout waiting for '+test);
        }
        await until('document.getElementById("extra")?.childElementCount === 22');
        /** Probes read exact float values, including the last partial band. */
        await script('point(69,39,true)');
        await until('document.getElementById("position").textContent === "69, 39" && request > 0');
        const read = await script('(async()=>{await probe(69,39);return Array.from(document.querySelectorAll("#rgb output"), x=>Number(x.title))})()');
        const film = readFileSync(join(root,'4.exr'));
        const row = film.length-(h-39)*(w*68+8)+8;
        assert.deepEqual(read,[2,1,0].map(k=>film.readFloatLE(row+4*(w*k+69))));
        assert.equal(await script('document.querySelector("#title").innerText'),'旧街');
        const rect = await script('document.querySelector("#stage").getBoundingClientRect().toJSON()');
        const touch = (type,u)=>call('Input.dispatchTouchEvent',{type,touchPoints:
            type==='touchEnd'?[]:[{x:rect.x+rect.width*u,y:rect.y+rect.height/2,id:1}]});
        await touch('touchStart',.5);await touch('touchMove',.72);await touch('touchEnd');
        await until('Math.abs(+document.querySelector("#split").getAttribute("aria-valuenow") - 72)<2');
        await script('document.querySelector("#split").focus()');
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft'});
        await until('Math.abs(+document.querySelector("#split").getAttribute("aria-valuenow") - 67)<2');
        await script('document.getElementById("heat").click()');
        assert.equal(await script('document.querySelector("#right").value'),'noise');
        await script('document.querySelector("#next").click()');
        assert.equal(await script('document.querySelector("#title").textContent'),'</script><b>夜雨</b>');
        assert.equal(await script('document.querySelector("#compare").hidden'),true);
        await script('document.querySelector("#more").click()');
        assert.equal(await script('document.querySelector("#reset").textContent'),'2×');
        for (const [width,height] of [[320,655],[845,385],[1144,515],[1270,850]]) {
            await size(width,height);
            await until('document.documentElement.scrollWidth<=document.documentElement.clientWidth && document.getElementById("stage").getBoundingClientRect().bottom<=innerHeight');
        }
        await call('Page.navigate',{url:pathToFileURL(join(root,'test-png.html')).href});
        await until('document.getElementById("verdict")?.textContent === "通过"');
        const byId = async (id,prop='textContent') => script('document.getElementById("'+id+'").'+prop);
        assert.equal(await byId("amount"),"0");
        assert.equal(await byId("threshold","value"),"255");
        await byId("threshold","focus()");
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft',windowsVirtualKeyCode:37});
        await until('$("threshold").value === "254"');
        assert.equal(await byId("title"),'4');
        await script('$("threshold").value=0;$("threshold").dispatchEvent(new Event("input"))');
        assert.equal(await byId("verdict"),'试算 · 超出上限');
        await byId("restore","click()");
        assert.equal(await byId("verdict"),'通过');
        await byId("heat","click()");
        assert.equal(await byId("right","value"),"noise");
        await byId("peak","click()");
        await until('$("position").textContent === shot.info.peak.join(", ") && Number($("core").lastChild.textContent)===shot.info.maximum');
        assert.equal(await script('document.querySelector("#bins i").title.startsWith("0 – 3")'),true);
        await byId("next","click()");
        assert.equal(await byId("peak","disabled"),true);
        assert.equal(await byId("title"),'16');
        assert.deepEqual(errors,[]);
    });
} finally {
    rmSync(root,{recursive:true,force:true});
}
