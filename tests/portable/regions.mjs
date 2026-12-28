import {browser} from './chrome.mjs';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';

const [folder,blocked,offline] = process.argv.slice(2);
const local=fileURLToPath(new URL('../../portable/serve.py',import.meta.url));
const server=spawn('python3',['-B',local,folder,'--port','0'],{stdio:['ignore','pipe','ignore']});
process.on('exit',()=>server.kill());
const gpu=process.env.TENON_TEST_RENDERER==='gpu';
try {
    const base=await new Promise((resolve,reject)=>{
        server.once('exit',()=>reject(new Error('Preview failed')));
        server.stdout.once('data',data=>resolve(String(data).trim().split(/\s+/).pop()));
    });
    await browser(gpu,async({call,script,errors})=>{
        for(const name of ['Page','Runtime','Log']) await call(name+'.enable');
        await call('Page.addScriptToEvaluateOnNewDocument',{source:
            'const actualFetch=window.fetch;window.fetch=(src,...args)=>'+
            'location.search.includes("missing=1")&&String(src).includes('+JSON.stringify(blocked)+')'+
            '?Promise.resolve(new Response(null,{status:404})):actualFetch(src,...args)'});
        async function run(url,render,missing=false) {
            const target=url+'?width=240&rays=128&debug=1&stride=1&ticks=56&fx=0&no-audio=1&renderer='+
                render+(missing?'&missing=1':'');
            await call('Page.navigate',{url:target});
            for(let i=0;i<1200;i++){
                await wait(70);
                assert.deepEqual(errors,[]);
                const d=await script('location.href==='+JSON.stringify(target)+'&&({...document.querySelector("canvas")?.dataset})');
                if(d?.state==='error') throw new Error(await script('document.body.innerText'));
                if(d?.state!=='complete'||(render==='gpu' && +d.completed<56)) continue;
                assert.equal(d.renderer,render==='gpu'?'webgpu':'wasm-rt');
                console.log(d.renderer,d.result);
                assert.match(d.result,missing?/2 swaps [|] Town/:/3 swaps [|] East [|] warm 1/);
                const stats=await script(`(async()=>{
                    let file;
                    const make=URL.createObjectURL;
                    URL.createObjectURL=data=>{file=data;return make(data);};
                    HTMLAnchorElement.prototype.click=()=>{};
                    document.getElementById('trace').click();
                    const traces=JSON.parse(await file.text()).samples;
                    return traces.map(t=>t.regions);
                })()`);
                assert.equal(stats.length,56);
                assert.ok(stats.every(s=>s.bytes<=s.budget && s.budget===196608 && s.spent<=1 && s.entities<=1));
                assert.ok(stats[0].pending>0 && stats[31].evicted>0);
                const end=stats.at(-1);
                assert.equal(end.failed,1);
                assert.equal(end.hits,missing?1:2);
                assert.ok(stats.every(s=>s.modelBudget===262144 && s.modelBytes<=s.modelBudget));
                if (!missing) {
                    assert.equal(end.modelHits,1);
                    assert.ok(end.reusedVertices>0 && end.modelSaved>0);
                }
                assert.ok(stats.some(s=>s.prepared && s.done===6 && s.total===6));
                const switches=missing?[32]:[32,53];
                for (const index of switches) {
                    assert.equal(stats[index].spent+stats[index].entities,0);
                    assert.equal(stats[index-1].prepared,1);
                }
                if(missing) assert.ok(end.blocks.failed>0);
                else {
                    assert.equal(end.readBytes,410987);
                    assert.equal(end.blocks.requests,url===base?8:0);
                }
                return;
            }
            throw Error(await script('document.body.innerText'));
        }
        await run(base,gpu?'gpu':'software');
        await run(base,'software',true);
        if(offline) {
            await call('Network.enable');
            await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
            await run(pathToFileURL(offline).href,'software');
        }
    });
} finally {server.kill();}
