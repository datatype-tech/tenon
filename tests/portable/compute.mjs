/** Exercise the actual WebGPU host with a recording device. The browser
 * integration tests separately compile WGSL and inspect rendered pixels. */
import assert from 'node:assert/strict';
import {motionBudget,storageBudget,qualityBudget,textureDeltas} from './buffers.mjs';
import {readFileSync} from 'node:fs';
const uri=name=>{
    let js=readFileSync(new URL('../../portable/web/'+name,import.meta.url),'utf8');
    if(name==='compute.js') js=js.replace('./transfers.js',uri('transfers.js')).replace('./still.js',uri('still.js'));
    return 'data:text/javascript;base64,'+Buffer.from(js).toString('base64');
};
textureDeltas((await import(uri('transfers.js'))).atlasChanges);
await (await import('./adapter.mjs')).adapterTests(await import(uri('adapter.js')));
const source = Buffer.from(readFileSync(new URL('../../portable/web/gpu.js',import.meta.url),'utf8')
    .replace('./adapter.js',uri('adapter.js')).replace('./pixels.js',uri('pixels.js')).replace('./compute.js',uri('compute.js')));
const {graphics,adaptive} = await import('data:text/javascript;base64,'+source.toString('base64'));
const memory = {buffer:new ArrayBuffer(16<<20)};
const writes = [], stages = [], copies = [], destroyed = [];
let bound, post, done, stats, surface;
const device = {
    limits:{maxBufferSize:16<<20,maxStorageBufferBindingSize:12<<20,maxTextureDimension2D:2048},
    lost:new Promise(()=>{}),addEventListener(){},
    createBindGroupLayout:({entries})=>{
        assert.deepEqual(entries.map(e=>e.binding),entries.length===8?[0,1,2,3,4,5,6,7]:[0,6,7,8]);
        return entries;
    },
    createPipelineLayout:x=>x,
    createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    createComputePipelineAsync:async({compute})=>compute.entryPoint,
    createBuffer:({size})=>({size,destroy(){destroyed.push(this);}}),
    createBindGroup:({entries})=>{
        if(entries.length===8) bound=entries;
        else {
            post=entries;
            for(const e of post.slice(0,3)) assert.equal(e.resource.buffer,bound[e.binding].resource.buffer);
        }
        return entries;
    },
    createCommandEncoder:()=>({
        beginComputePass:()=>({
            setPipeline(program){stages.push(program);},
            setBindGroup(i,b){
                assert.equal(i,0);
                assert.equal(b,['denoise','resolve'].includes(stages.at(-1))?post:bound);
            },
            dispatchWorkgroups(x,y){
                assert.deepEqual([x,y], stages.at(-1)==='raygen'?[12,7]:[21,12]);
            },
            end(){}
        }),
        copyBufferToTexture({buffer,bytesPerRow},dest,size){
            assert.equal(buffer,bound[7].resource.buffer);
            copies.push([bytesPerRow,...size]);
        },
        finish(){}
    }),
    queue:{
        writeBuffer(buffer,o,mem,addr,n){
            assert.equal(mem,memory.buffer);
            assert.equal(o,addr===4144 ? 48 : addr===12304 ? 16 : addr===16384 ? 32768 : 0);
            assert.ok(n<=buffer.size && addr+n<=mem.byteLength);
            writes.push([addr,n]);
        },
        submit(){},onSubmittedWorkDone(){return new Promise(resolve=>{done=resolve;});}
    }
};
const target={
    cloneNode(){return {...target};},replaceWith(){},
    getContext(name){
        assert.equal(name,'webgpu');
        return {configure:o=>assert.equal(o.format,'rgba8unorm'),getCurrentTexture(){}};
    }
};
Object.assign(globalThis,{document:{getElementById:()=>target},GPUShaderStage:{COMPUTE:4},
    GPUBufferUsage:{STORAGE:1,COPY_SRC:2,COPY_DST:4},GPUTextureUsage:{COPY_DST:1,RENDER_ATTACHMENT:2}});
const adapter={info:{isFallbackAdapter:false},requestDevice:async()=>device};
const attempts=[]; let available=false;
Object.defineProperty(globalThis,'navigator',{value:{gpu:{requestAdapter:async settings=>{
    attempts.push(settings); return attempts.length>1 && available ? adapter : null;
}}}});
const missing = graphics(()=>memory,{dataset:{}},'webgpu',{},assert.fail);
await assert.rejects(missing.prepare({},()=>{}),/adapter unavailable/);
assert.deepEqual(attempts.splice(0),[{powerPreference:"high-performance"},undefined]);
available=true; const host = {dataset:{}};
const player = graphics(()=>memory,host,'webgpu',{storage:b=>stats=b,measuring:()=>false});
await player.prepare({tenon_shader:()=>0},()=>{});
assert.deepEqual(attempts,[{powerPreference:"high-performance"},undefined]);
assert.equal(player.api.graphics(),1);
const ptr=64;
const packet = new Uint32Array(memory.buffer,ptr,19);
packet.set([ptr+164,4096,8192,12288,16384,20000,3072,144,12,32,4,4092,161*90*16,192*90*4,161,90,192,2,4]);
new Float32Array(memory.buffer,ptr+164+42*4,2).set([96,54]);
const progress = new Float32Array(memory.buffer,ptr+164+54*4,2);
async function frame(expected,cached=false,phase=0,channel=0,moving=0) {
    new Float32Array(memory.buffer,ptr+164+37*4,2).set([channel,phase]);
    new Float32Array(memory.buffer,ptr+164+(176*4+3)*4,1)[0]=moving;
    progress.set([+cached,4]);
    assert.equal(player.api.geometry(ptr),1);
    assert.equal(player.busy(true),true);
    const start=cached?[]:phase>=3||channel?['raygen']:['raygen','estimate'];
    assert.deepEqual(stages.splice(0),[...start,...(lens[0]?['denoise']:[]),'resolve']);
    if(lens[0]) assert.ok(post[3].resource.buffer.size>=161*90*4);
    assert.equal(+host.dataset.cached,+cached);
    assert.deepEqual(copies.pop(),[768,161,90]);
    assert.deepEqual(writes.splice(0),expected);
    done();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(player.busy(true),false);
    assert.equal(host.dataset.completed,host.dataset.submitted);
}
const lens=new Float32Array(memory.buffer,ptr+164+(184*4+3)*4,1);
const params=[[ptr+164,3072]], geometry=[[4096,144],[8192,12],[12288,32],[16384,4]];
await frame([...params,...geometry,[20000,4092]]);
await frame(params);
await frame(params,true);
await frame(params,false,3);
await frame(params,false,0,1);
await frame(params,false,0,0,1);
await motionBudget(memory.buffer,ptr,packet,frame,params,geometry,()=>stats);
packet[18]++;
await frame([...params,[20000,4092]]);
packet[11]=4100;
await frame([...params,[20000,4100]]);
assert.equal(destroyed.length,1);
lens[0]=1;
await frame(params);
await frame(params,true);
lens[0]=0;
await storageBudget(packet,frame,()=>stats,params,geometry);
packet[11]=16<<20;
assert.throws(()=>player.api.geometry(ptr),/limits/);
const fallback = graphics(()=>memory,host,'auto');
await fallback.prepare({tenon_shader:()=>0},()=>{});
assert.equal(fallback.api.geometry(ptr),0);
assert.equal(host.dataset.renderer,'wasm-rt');
assert.ok(host.dataset.gpuMessage.includes('limits'));

/** Explicit WebGPU must surface asynchronous device failure. Only auto is
 * allowed to continue the same simulation on the Wasm ray tracer. */
for (const mode of ['webgpu','auto']) {
    let release;
    device.lost = new Promise(r=>{release=r;});
    const canvas = {dataset:{}}, failures = [];
    const gl = graphics(()=>memory,canvas,mode,null,e=>failures.push(e.message));
    await gl.prepare({tenon_shader:()=>0},()=>{});
    assert.equal(canvas.dataset.renderer,'webgpu');
    release({message:'simulated'});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(gl.api.graphics(),0);
    if (mode==='auto') {
        assert.deepEqual(failures,[]);
        assert.equal(canvas.dataset.renderer,'wasm-rt');
    } else {
        assert.deepEqual(failures,['Device lost: simulated']);
        assert.equal(canvas.dataset.renderer,'webgpu');
    }
}
/** Reverse software readbacks. Keep the last canvas intact until the replacement has actually arrived. */
const mapped = [], display = [], failures = [];
globalThis.GPUMapMode = {READ:1};
globalThis.ImageData = class { constructor(data) { this.data=data; } };
target.getContext = function(name){
    assert.equal(name,'2d'); surface=this;
    return {putImageData:image=>display.push(image.data[0])};
};
const encode = device.createCommandEncoder;
device.createCommandEncoder = ()=>({...encode(),copyBufferToBuffer(){}});
device.lost = new Promise(()=>{});
device.createBuffer = ({size})=>{
    const data = new ArrayBuffer(size);
    return {size,destroy(){},unmap(){},getMappedRange:()=>data,
        mapAsync:()=>new Promise((resolve,reject)=>mapped.push({reject,show(n){
            new Uint8Array(data)[0]=n; resolve();
        }}))};
};
packet[11]=4100;
adapter.info.isFallbackAdapter=true;
await (await import('./adapter.mjs')).automaticSoftware(graphics,memory);
for (const lost of [false,true]) {
    const canvas={dataset:{}};
    const game=graphics(()=>memory,canvas,'webgpu',null,e=>failures.push(e.message));
    await game.prepare({tenon_shader:()=>0},()=>{});
    surface.width=222;
    for(let n=0;n<2;n++)assert.equal(game.api.geometry(ptr),1);
    assert.equal(mapped.length,2);
    assert.equal(surface.width,222);
    let finished=false;
    const end=game.finish().then(()=>{finished=true;});
    if (lost) mapped.pop().reject(new Error('Final readback failed'));
    else mapped.pop().show(2);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(finished,false);
    mapped.pop().show(1);
    await end;
    assert.equal(game.busy(true),false);
    if (!lost) assert.equal(canvas.dataset.completed,2);
    assert.equal(surface.width,packet[14]);
    assert.deepEqual(display,lost?[2,1]:[2]);
}
assert.deepEqual(failures,['Final readback failed']);
qualityBudget(adaptive);
