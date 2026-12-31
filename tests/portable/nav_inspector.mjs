import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {obstacles} from "./nav_obstacles.mjs";
import {browser,navigate} from "./chrome.mjs";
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
    const island = JSON.parse(await readFile(new URL("../../samples/library/landscape/Beacon.terrain.json",import.meta.url),"utf8"));
    const tested = await script(`new Promise((resolve,reject)=>{
        const url=URL.createObjectURL(new Blob([script],{type:"text/javascript"}))
        const probe=new Worker(url)
        const stop=()=>{probe.terminate();URL.revokeObjectURL(url)}
        probe.onerror=e=>{stop();reject(Error(e.message))}
        probe.onmessage=e=>{stop();resolve(e.data)}
        const query={heightfield:true,start:[9.1875,19.3125],end:[-6.1875,-11.4375]}
        probe.postMessage({wasm,mesh:${JSON.stringify(island)},query})
    })`);
    assert(!tested.error,tested.error);
    assert.equal(tested.result.status,"found");
    assert.equal(tested.result.route.length,110);
    assert.equal(tested.result.cost,1298);
    assert.equal(tested.result.walkable.split("1").length-1,2301);
    assert(Math.abs(tested.result.distance-51.02320484)<1e-5);
    await click("#links input");
    await until('result?.distance===3');
    assert.equal(await script("result.links[1]"),0);
    await click("#undo");
    await until("result?.cells.length===7");
    await obstacles({call,script,click,until});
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

    const english=pathToFileURL(process.argv[2]);
    english.searchParams.set("lang","en");
    await navigate(call,()=>call("Page.navigate",{url:english.href}));
    await until('document.documentElement.lang==="en"&&document.getElementById("status")?.dataset.state==="found"');
    assert.deepEqual(await script("result"),JSON.parse(process.argv[3]));
    assert.equal(await script('document.getElementById("status").textContent'),"Reachable");
    assert.equal(await script('document.getElementById("save-mesh").textContent'),"Export mesh");
    await click("#obstacle");
    assert.equal(await script('field("kind").options[0].text'),"Box");
    assert.equal(await script("document.documentElement.scrollWidth"),350);
    assert.deepEqual(errors,[]);
});
