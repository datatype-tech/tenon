import {browserPacing, verifyPacing} from './frame-pacing.mjs';
import {testTileUsers} from './tile_requests.mjs';
import {verifyMetrics} from './frame-metrics.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {browser} from './chrome.mjs';

const viewer = new URL('../../editor/frames/', import.meta.url);
const source = ['timing.js','pacing.js','trace.js'].map(path=>readFileSync(new URL(path,viewer),'utf8')).join('\n') + '\nexport default TenonTrace;export {TenonPacing};';
const {default:{decode, stats, csv},TenonPacing} = await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const web = {version:1, samples:[
    {frame:2, cpu:0, ms:21, bytes:1048576, scene:{triangles:75,retainedTriangles:12,leaf:8,depth:23},
        regions:{reused:7, reusedBytes:1048576, sources:5, requested:4, resident:3, prefetchErrors:1,
            blocks:{queued:5}}, pages:{count:8, resident:3}},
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
native.traceEvents[0].args.pipelines={created:2,valid:1,loaded:2097152,hits:1,ns:5400000};
native.traceEvents[4].args.pipelines={created:2,valid:0,loaded:0,hits:0,ns:0};
native.traceEvents[0].args.nvPresent=19;
Object.assign(native.traceEvents[0].args,{dlss:'balanced',rayReconstruction:true,dlssTarget:60,
    presentation:'vulkan',reflex:'boost',frameLimit:6,frameMultiplier:3,generated:2,totalGenerated:4,
    dlssFrame:3,dlssMs:16.666667,dlssModel:'F',dlssResets:1,rows:450,jitter:[-.25,1/6]});
Object.assign(native.traceEvents[0].args,{rays:800,filmWidth:800,filmHeight:450});
Object.assign(native.traceEvents[4].args,{rays:960,filmWidth:960,filmHeight:540});
native.traceEvents[0].args.nvTiming=[{id:5,simUs:40,submitUs:10,gpuUs:900,inputToGpuUs:2600}];
native.traceEvents[0].args.displayGpu={frame:0,gpuUs:{blit:895,blits:1}};
Object.assign(native.traceEvents[0].args.gpuUs,{tiles:2,batches:1,filmReadBytes:1572864});
native.traceEvents[0].args.gpuUs.build=18;
native.traceEvents[0].args.geometry={instances:3,built:1,reused:2,builtFaces:512,reusedFaces:1024,
    evicted:3,inactiveBytes:1572864,retainedTop:false,grouped:true,refit:false};
native.traceEvents[0].args.gpuInvocations={compute:22016,filter:22016};
native.traceEvents[4].args.gpuInvocations={compute:-1,filter:0};
native.traceEvents[4].args.nvPresent=5;
native.traceEvents.push(stage('resolve',2,0,{gpuUs:{input:34,rr:830,download:89,tone:125,inputUploadBytes:0,outputReadBytes:0}}));
native.displayGpu={frame:2,gpuUs:{input:45,blit:340,generation:1450,hud:92,hudUploadBytes:98304,outputReadBytes:3145728,evaluations:2,blits:3}};
native.nvTiming=[{id:19,simUs:15,submitUs:32,inputToGpuUs:1200,gpuUs:950,presentUs:3,driverUs:0}];
const checkpoint={frame:3,tick:19,point:'lantern',file:'game.bid',line:52,break:true,values:{x:0.5,name:'<i>test</i>'}};
web.scripts=[checkpoint];
native.traceEvents.push({cat:'tenon.script',ph:'i',name:'checkpoint',args:{frame:2,script:checkpoint}});
const coverage={maps:[{id:0,material:2,slot:0,width:257,height:131,runs:'1r1x1w1l1f10x1r7x'}],omitted:0};
web.samples[1].mips={coverage,sampled:4,prioritized:3,feedbackBytes:16};
native.traceEvents[0].args.mips={coverage,sampled:1,prioritized:0,feedbackBytes:4};
web.samples[2].mips={coverage:{maps:[{...coverage.maps[0], runs:'99999x'}]}};
const a = decode(web), b = decode(native);
assert.equal(b.byId.get(2).dlssRows,450);
assert.equal(b.byId.get(2).totalGenerated,4);
assert.equal(b.byId.get(2).reflex,'boost');
assert.equal(b.byId.get(2).dlssModel,'F');
assert.equal(b.byId.get(2).dlssResets,1);
assert.deepEqual(b.byId.get(2).jitter,[-.25,1/6]);
assert.equal(b.byId.get(0).dlssFrame,undefined);
assert.equal(a.rows[1].tileCoverage,coverage);
assert.equal(b.byId.get(2).tileCoverage,coverage);
assert.equal(a.rows[1].tileSampled,4);
assert.equal(a.rows[1].tilePrioritized,3);
assert.equal(b.byId.get(2).tilePrioritized,0);
assert.equal(b.byId.get(2).tileFeedback,4);
assert.equal(a.rows[2].tileSampled,undefined);
assert.deepEqual(a.rows[1].scripts,[checkpoint]);
assert.deepEqual(b.byId.get(2).scripts,[checkpoint]);
assert.equal(a.rows[0].frame,2);
assert.equal(a.rows[0].retainedTriangles,12);
assert.equal(b.byId.get(2).retainedTriangles,25);
assert.equal(a.rows[0].regionSaved,1);
assert.deepEqual(['streamSources','streamRequests','streamResident','streamErrors'].map(k=>a.rows[0][k]),[5,4,3,1]);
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
assert.equal(b.byId.get(2).gpuHud,.092);
assert.equal(b.byId.get(2).gpuHudUpload,.09375);
verifyMetrics(native,b,stats,decode,csv);
verifyPacing(decode,TenonPacing);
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
        await testTileUsers(script);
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
        assert.match(await script('el("details").textContent'),/NVIDIA 低延迟.*呈现编号5.*输入采样至 GPU 完成2\.6 ms/);
        await script('el("metric").value="gpuRR";el("metric").onchange();el("peak").click()');
        assert.match(await script('el("details").textContent'),/DLSS 光线重建0\.83 ms.*帧生成调用2 次/);
        assert.match(await script('el("details").textContent'),/输入采样至 GPU 完成1\.2 ms/);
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
        await browserPacing(script,open,until);
        if (process.argv[3]) {
            const data = readFileSync(process.argv[3], 'utf8');
            const frames = decode(JSON.parse(data)).rows;
            await open([['Live.json',data]]);
            await until('el("name").textContent==="Live.json"');
            assert.match(await script('el("details").textContent'),/NVIDIA DLSS/);
            assert.match(await script('el("details").textContent'),/输入尺寸\d+ × \d+/);
            assert.match(await script('el("details").textContent'),/累计重置1/);
            await script('el("csv").click()');
            assert.equal(await script('saved.text()'), csv(frames));
        }
    });
}
