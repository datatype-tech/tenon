import assert from "node:assert/strict";
import {browser} from "./chrome.mjs";
import {setTimeout as wait} from "node:timers/promises";
import {pathToFileURL} from "node:url";

await browser(false, async ({script, call, errors}) => {
    const until = async expression => {
        for (let i=0;i<200;i++) {
            if (await script(expression)) return;
            assert.deepEqual(errors,[]);
            await wait(50);
        }
        throw Error(await script("document.body.innerText"));
    };
    const click = selector => script("document.querySelector("+JSON.stringify(selector)+").click()");
    await call("Runtime.enable");
    await call("Page.enable");
    await call("Page.navigate",{url:pathToFileURL(process.argv[2]).href});
    await until('document.getElementById("status")?.dataset.state==="found"');
    assert.deepEqual(await script("result"),JSON.parse(process.argv[3]));
    assert.equal(await script("document.querySelector('#links').childElementCount"),2);
    assert.equal(await script("document.querySelectorAll('i').length"),0);
    await click("#links input");
    await until('result?.distance===3');
    assert.equal(await script("result.links[1]"),0);
    await click("#undo");
    await until("result?.cells.length===7");
    await click("#paint");
    await script("selectCell({id:3})");
    await until('result?.status==="blocked"');
    await click("#add-link");
    await script("document.querySelector('#name').value='Zip';document.querySelector('#new-link').requestSubmit()");
    await until("result?.links[1]===2");
    await click("#swap");
    await until('result?.status==="blocked"');
    await click("#links .row:last-child button");
    await until("mesh.links.length===2 && !active");
    await click("#undo");
    await until("mesh.links.length===3 && !active");
    await click("#start");
    await call("Emulation.setDeviceMetricsOverride",{width:350,height:820,mobile:true,deviceScaleFactor:1});
    await until("canvas.clientWidth===350 && width===350");
    assert.equal(await script("document.documentElement.scrollWidth"),350);
    assert.equal(await script("pick(...toScreen(nodes[7])).id"),7);
    await click("#view");
    assert.equal(await script("document.getElementById('rotate').disabled"),true);
    await click("#view");
    await click("#rotate");
    await click("#fit");
    await click("#in");
    await click("#out");
    assert.ok(await script("Math.abs(zoom-1)<1e-6"));
});
