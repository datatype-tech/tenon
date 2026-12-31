import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {browser} from './chrome.mjs';

const [, , file, version, review] = process.argv;
await browser(false, async ({call,script}) => {
    await call('Page.navigate', {url:pathToFileURL(file).href});
    for (let i=0; i<120 && !await script('document.querySelector("#release")?.value'); i++)
        await new Promise(r=>setTimeout(r,50));
    assert.equal(await script('document.querySelector("#release").value'), version);
    assert.equal(await script('records.length'),1);
    assert.equal(await script('records[0].tests.length'),2);
    /** Offline file imports must impose the same gate as qualify report. */
    const accepted = await script(String.raw`(async()=>{
        const attempt = async r => {
            const before = records.length;
            await load([new File([JSON.stringify(r)], 'check.json')]);
            return records.length !== before;
        };
        const client=structuredClone(records[0]);
        const results=[await attempt(client)];
        client.tests[0].metrics.image="missing";
        results.push(await attempt(client));
        const gpu=structuredClone(records[0]);
        gpu.tests[1].status='pass';
        results.push(await attempt(gpu));
        return results;
    })()`);
    assert.deepEqual(accepted, [true,false,false]);
    await call('Emulation.setDeviceMetricsOverride',{width:351,height:760,mobile:true,deviceScaleFactor:1});
    await call('Page.navigate',{url:pathToFileURL(review).href});
    for (let i=0; i<120 && !await script('document.querySelector("#new-label")?.innerText'); i++)
        await new Promise(r=>setTimeout(r,50));
    assert.equal(await script('$("new-label").textContent'), '当前 · '+version);
    assert.equal(await script('$("device").textContent'), '含模拟或待验设备');
    await script('$("new-label").click()');
    assert.equal(await script('$("new-info").innerText.includes("emulated")'), true);
    assert.equal(await script('document.documentElement.scrollWidth'),351);
});
