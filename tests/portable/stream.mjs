import {browser} from './chrome.mjs';
import {previewServer} from './preview-server.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const [folder,offline,kind] = process.argv.slice(2);
const mips = kind==='mips', tiles=kind==='tiles', ticks=tiles ? 32 : mips ? 42 : 6;
const server = await previewServer(folder);
const gpu = process.env.TENON_TEST_RENDERER==='gpu';
try {
    const base = server.url;
    assert.equal((await fetch(base+'pages/index.txt')).status,404);
    assert.equal((await fetch(base+'pages/'+'0'.repeat(64)+'.tpg')).status,404);
    await browser(gpu, async ({call,script,errors})=>{
        for (const name of ['Page','Network','Runtime','Log']) await call(name+'.enable');
        await call('Page.addScriptToEvaluateOnNewDocument',{source:
            'const actualFetch=window.fetch;let firstBlock;window.fetch=(src,...args)=>{'+
            'if(String(src).includes("pages/")){firstBlock??=String(src);'+
            'if(location.search.includes("missing=1") || (location.search.includes("partial=1") && firstBlock===String(src)))'+
            'return Promise.resolve(new Response(null,{status:404}));} return actualFetch(src,...args)}'});
        async function run(url,renderer,extra='') {
            const params = '?width=240&rays=128&demo=1&debug=1&stride=1&ticks='+ticks+'&fx=1&no-audio=1&renderer=';
            const target = url+params+renderer+extra;
            await call('Page.navigate',{url:target});
            for (let i=0;i<1600;i++) {
                await wait(75);
                assert.deepEqual(errors,[]);
                const d = await script('location.href==='+JSON.stringify(target)+'&&({...document.querySelector("canvas")?.dataset})');
                if (d?.state==='error') throw new Error(await script('document.body.innerText'));
                if (d?.state!=='complete' || (renderer==='gpu' && +d.completed<ticks)) continue;
                assert.equal(d.renderer,renderer==='gpu'?'webgpu':'wasm-rt');
                assert.match(d.result,tiles ? /Pages \| 32 frames/ : mips ? /Leaves \| 42 frames/ : /Marble \| 6 frames/);
                const stats = await script(`(async()=>{
                    let file;
                    const make = URL.createObjectURL;
                    URL.createObjectURL = data=>{ file=data; return make(data); };
                    HTMLAnchorElement.prototype.click = ()=>{};
                    document.getElementById('trace').click();
                    const traces = JSON.parse(await file.text()).samples;
                    return {transfers:traces.map(t=>[t.buffers?.textureWritten,t.buffers?.textureCopied]),
                        samples:traces.map(t=>t.mips||t.pages),buffers:traces.map(t=>t.buffers?.texture), text:document.getElementById('counters').textContent,
                        requests:performance.getEntriesByType("resource").filter(r=>r.name.endsWith(".tpg")).length,
                        triangles:traces.map(t=>t.scene.triangles)};
                })()`);
                assert.equal(stats.samples.length,ticks);
                assert.ok(stats.triangles.every(n=>n>0), JSON.stringify(stats));
                assert.match(stats.text,tiles ? /Tiles/ : mips ? /Mips/ : /blocks/);
                console.log(d.renderer,stats.text,stats.triangles,stats.samples.at(-1).blocks);
                return stats;
            }
            throw new Error(await script('document.body.innerText'));
        }
        const normal = await run(base,gpu?'gpu':'software');
        const first = normal.samples[0], final = normal.samples.at(-1);
        if (tiles) {
            assert.ok(normal.samples.every(m=>m.tableBytes===104 && m.feedbackBytes===4 && m.spent<=1 && m.bytes<=65536));
            assert.equal(first.sampled,0);
            assert.ok(normal.samples.some(m=>m.sampled && m.prioritized));
            assert.equal(final.coverage.omitted,0);
            const edge=final.coverage.maps[0].requests[0][3];
            assert(Number.isInteger(edge) && edge>0 && edge<=8192);
            assert.deepEqual(final.coverage.maps,[{id:0,material:1,slot:0,width:257,height:131,
                runs:'1r14x1r5x1r1x',requests:[[0,0,1,edge],[0,2,1,edge]],extraRequests:0}]);
            assert.equal(final.tiles,3);
            assert.equal(final.tilePending,0);
            assert.equal(final.bytes,44452);
            assert.equal(normal.requests,3);
            assert.equal(final.blocks.failed,0);
            if (gpu) {
                assert.ok(normal.transfers.every(([w])=>w<=16488));
                assert.deepEqual(normal.transfers.at(-1),[0,0]);
            }
            const mixed=await run(base,'software','&partial=1');
            const partial=mixed.samples.at(-1);
            assert.ok(partial.blocks.failed>=1);
            assert.match(partial.coverage.maps[0].runs,/1w/);
            assert.equal(partial.tiles,2);
            assert.equal(partial.tilePending,1);
            const lost=await run(base,'software','&missing=1');
            assert.ok(lost.samples.every(m=>m.bytes===3236 && m.tilePending===3));
            await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
            const embedded=await run(pathToFileURL(offline).href,'software');
            assert.equal(embedded.requests,0);
            assert.deepEqual(embedded.samples.slice(0,4).map(m=>m.tiles),[1,2,3,3]);
            assert.deepEqual(embedded.samples.at(-1).coverage,final.coverage);
            assert.equal(embedded.samples.at(-1).bytes,44452);
            assert.ok(embedded.samples.some(m=>m.sampled && m.prioritized));
            return;
        }
        if (mips) {
            assert.equal(first.bytes,21844);
            assert.ok(normal.samples.every(s=>s.count===1 && !s.failed && s.bytes<=s.budget && s.spent<=1));
            assert.equal(normal.samples[22].bytes,21844);
            assert.equal(final.bytes,5592404);
            assert.equal(final.blocks.failed,0);
            assert.equal(normal.requests,5);
            if (gpu) {
                assert.deepEqual(normal.transfers[22],[0,21844]);
                assert.ok(normal.transfers.some(([sent,kept])=>sent===4194304 && kept===1398100));
                assert.ok(normal.buffers[22]<30000);
                assert.ok(normal.buffers.at(-1)>=5592404);
            }
            const mixed=await run(base,'software','&partial=1&intro=1');
            assert.equal(mixed.samples.at(-1).count,2);
            assert.equal(mixed.samples.at(-1).bytes,5592404+21844);
            assert.equal(mixed.samples.at(-1).pending,1);
            assert.ok(mixed.samples.at(-1).blocks.failed>=1);
            const failed=await run(base,'software','&missing=1');
            assert.ok(failed.samples.every(s=>s.bytes===21844 && !s.promotions));
            assert.ok(failed.samples.at(-1).blocks.failed>=1);
            await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
            const local=await run(pathToFileURL(offline).href,'software');
            assert.equal(local.requests,0);
            assert.equal(local.samples[5].bytes,5592404);
            assert.equal(local.samples.at(-1).promotions,8);
            assert.equal(local.samples.at(-1).drops,4);
            return;
        }
        assert.equal(first.reads,1);
        assert.ok(first.pending>0 && first.blocks.pending===2);
        assert.equal(final.blocks.failed,0);
        assert.ok(final.reads>=3 && final.reads<=5);
        assert.ok(normal.triangles[2]>normal.triangles[0]);
        assert.ok(final.blocks.received>0 && final.blocks.received<=6*65536);
        assert.ok(normal.requests>=2 && normal.requests<=6);
        assert.equal(final.blocks.reads,final.reads-1);
        const failed = await run(base,'software','&missing=1');
        assert.ok(failed.samples.every(s=>s.reads===1 && s.resident===1));
        assert.ok(failed.samples.at(-1).blocks.failed>=1);
        await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
        const embedded = await run(pathToFileURL(offline).href,'software');
        assert.equal(embedded.requests,0);
        assert.deepEqual(embedded.samples.map(s=>s.reads),[2,3,4,4,5,6]);
        assert.equal(embedded.samples.at(-1).blocks.requests,0);
    });
} finally { server.close(); }
