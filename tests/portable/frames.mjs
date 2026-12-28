import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {browser} from './chrome.mjs';

const viewer = new URL('../../editor/frames/', import.meta.url);
const source = readFileSync(new URL('trace.js',viewer),'utf8') + '\nexport default TenonTrace;';
const {default:{decode, stats, csv}} = await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const web = {version:1, samples:[
    {frame:2, cpu:0, ms:21, bytes:1048576, scene:{triangles:75,retainedTriangles:12,leaf:8,depth:23},
        regions:{reused:7, reusedBytes:1048576, blocks:{queued:5}}, pages:{count:8, resident:3}},
    {frame:3, cpu:20.25, ms:30, gpu:{trace:3, estimate:0, resolve:2.5}, pages:{count:8, resident:7}},
    {frame:4, cpu:2.5, ms:22, scene:{triangles:15}, renderer:'<i>backend</i>', buffers:{written:524288, total:4194304}}
]};
function stage(name, frame, dur, extras={}) {
    return {cat:'tenon', ph:'X', name, dur, args:{frame,...extras}};
}
const native = {traceEvents:[
    stage('trace',2,3000,{backend:'compute',triangles:50,retainedTriangles:25,depth:31,leaf:7,regions:{reused:9,reusedBytes:2097152}, pool:{active:21,hits:10,written:65536,
        fixed:2097152,binding:134217728,heapUsage:33554432,heapBudget:1073741824}, gpuUs:{trace:110,resolve:56}}),
    stage('bvh',2,150), stage('hud',2,13), stage('scene',2,837),
    stage('trace',0,230), stage('pose',0,80), stage('submit',0,100),
    stage('submit',0,21), stage('__proto__',0,50000),
    {...stage('trace',2,33000),cat:'other'}
]};
const checkpoint={frame:3,tick:19,point:'lantern',file:'game.bid',line:52,break:true,values:{x:0.5,name:'<i>test</i>'}};
web.scripts=[checkpoint];
native.traceEvents.push({cat:'tenon.script',ph:'i',name:'checkpoint',args:{frame:2,script:checkpoint}});
const coverage={maps:[{id:0,material:2,slot:0,width:257,height:131,runs:'1r1x1w1l1f10x1r7x'}],omitted:0};
web.samples[1].mips={coverage};
native.traceEvents[0].args.mips={coverage};
web.samples[2].mips={coverage:{maps:[{...coverage.maps[0], runs:'99999x'}]}};
const a = decode(web), b = decode(native);
assert.equal(a.rows[1].tileCoverage,coverage);
assert.equal(b.byId.get(2).tileCoverage,coverage);
assert.deepEqual(a.rows[1].scripts,[checkpoint]);
assert.deepEqual(b.byId.get(2).scripts,[checkpoint]);
assert.equal(a.rows[0].frame,2);
assert.equal(a.rows[0].retainedTriangles,12);
assert.equal(b.byId.get(2).retainedTriangles,25);
assert.equal(a.rows[0].regionSaved,1);
assert.equal(a.rows[0].treeDepth,23);
assert.equal(a.rows[0].queued,5);
assert.equal(b.byId.get(2).regionReuse,9);
assert.equal(b.byId.get(2).leaf,7);
assert.equal(a.rows[0].wasm,1);
assert.equal(a.rows[1].gpuPost,2.5);
assert.equal(a.rows[2].written,.5);
assert.equal(a.rows[2].buffers,4);
assert.deepEqual(stats(a.rows,'gpuFill'),{count:1,index:1,average:0,peak:0,p95:0});
assert.equal(stats(a.rows,'gpuTrace').count,1);
assert.equal(stats(a.rows,'gpuTrace').index,1);
assert.equal(stats(a.rows,'nodes'),null);
assert.equal(stats(Array.from({length:100},(_,i)=>({host:100-i})),'host').p95,95);
assert.equal(b.rows[0].frame,0);
assert.ok(Math.abs(b.rows[0].stages.submit-.121)<1e-9);
assert.equal(b.byId.get(2).host,4);
assert.equal(b.byId.get(2).gpuSlots,21);
assert.equal(b.byId.get(2).gpuHits,10);
assert.equal(b.byId.get(2).gpuBinding,128);
assert.equal(b.byId.get(2).gpuFixed,2);
assert.equal(b.byId.get(2).heapUsage,32);
assert.equal(b.byId.get(2).heapBudget,1024);
assert.equal(a.rows[1].heapBudget,undefined);
assert.equal(b.byId.get(2).vertexWrite,1/16);
assert.equal(b.byId.get(2).gpuTrace,.11);
assert.equal(b.byId.get(2).gpuPost,.056);
assert.equal(b.byId.get(2).gpuFill,undefined);
assert.match(csv(a.rows),/^frame,host_ms,interval_ms,gpuTrace_ms/);
assert.match(csv(a.rows),/\r\n2,0,21,,,,75,/);
assert.doesNotMatch(csv(a.rows),/backend/);
for (const bad of [null, {}, {version:4,samples:web.samples}, {traceEvents:[]},
    {traceEvents:[stage('trace',0,-1)]}, {traceEvents:[stage('trace',.5,2)]},
    {version:1,samples:[...web.samples,...web.samples]}, {version:1,samples:[{frame:1,cpu:'0'}]}])
    assert.throws(()=>decode(bad));

if (process.argv[2]) {
    process.env.CHROME ||= process.argv[2];
    await browser(false, async ({call, script, errors})=>{
        await call('Page.enable');
        await call('Runtime.enable');
        await call('Network.enable');
        await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
        await call('Page.navigate',{url:new URL('index.html',viewer).href});
        async function until(test) {
            for (let i=0;i<120;i++) {
                if (await script(test)) return;
                assert.deepEqual(errors,[]);
                await wait(50);
            }
            throw Error(test);
        }
        await until('!!document.querySelector("#files")?.onchange');
        await script('window.el = id => document.getElementById(id)');
        async function open(inputs) {
            await script('(()=>{ const files=new DataTransfer(); for (const [name,text] of '+JSON.stringify(inputs)+
                ') files.items.add(new File([text],name));el("files").files=files.files;el("files").onchange(); })()');
        }
        await open([['<b>Trace</b>.json',JSON.stringify(web)],['native.json',JSON.stringify(native)]]);
        await until('!el("report").hidden');
        assert.equal(await script('el("name").childElementCount'),0);
        assert.match(await script('el("frame").textContent'),/#3 · 20.25 ms/);
        assert.match(await script('el("details").textContent'),/断点 · lantern.+19.+game.bid:52/);
        assert.equal(await script('el("details").querySelector("i")'),null);
        assert.match(await script('el("details").textContent'),/对照 · #2/);
        assert.equal(await script('el("tiles").hidden'),false);
        assert.match(await script('el("tile-states").textContent'),/等待读取1预算受限1读取失败1/);
        assert.match(await script('el("tile-cell").textContent'),/本块/);
        await script('el("tile-jump").click();el("tile-jump").click()');
        assert.match(await script('el("tile-cell").textContent'),/预算受限/);
        await script('el("tile-jump").click()');
        assert.match(await script('el("tile-cell").textContent'),/读取失败/);
        await script('el("tile-image").onchange()');
        const move = () => script('el("tile-grid").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight"}))');
        await move();
        assert.match(await script('el("tile-cell").textContent'),/未请求.*父层/);
        await move();
        assert.match(await script('el("tile-cell").textContent'),/等待读取.*常驻层/);
        await script('el("tile-mip").selectedIndex=2;el("tile-mip").onchange()');
        assert.match(await script('el("tile-grid-size").textContent'),/共 2 块/);
        await script('el("plot").dispatchEvent(new KeyboardEvent("keydown",{key:"End"}))');
        assert.equal(await script('el("tile-info").hidden'),true);
        assert.match(await script('el("details").textContent'),/<i>backend<\/i>/);
        assert.equal(await script('el("details").querySelector("i")'),null);
        await script('el("swap").click();el("first").click()');
        assert.match(await script('el("frame").textContent'),/^#0/);
        await script('el("skip").value=1;el("skip").onchange();el("remove").click()');
        assert.equal(await script('el("second").hidden'),true);
        await open([['truncated.json','{"test":']]);
        await until('!el("alert").hidden');
        assert.equal(await script('el("name").textContent'),'native.json');
        await call('Emulation.setDeviceMetricsOverride',{width:320,height:680,deviceScaleFactor:2.5,mobile:true});
        await until('el("plot").width===Math.round(el("plot").clientWidth * 2.5)');
        assert.ok(await script('document.body.scrollWidth <= innerWidth'));
        await script('URL.createObjectURL=blob=>{window.saved=blob;return "blob:local"};'+
            'HTMLAnchorElement.prototype.click=()=>{};el("csv").click()');
        assert.equal(await script('saved.text()'),csv(b.rows));
    });
}
