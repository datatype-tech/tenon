// Exercise the actual WebGPU host with a recording device. The browser
// integration tests separately compile WGSL and inspect rendered pixels.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source = readFileSync(new URL('../../portable/web/gpu.js',import.meta.url));
const {graphics} = await import('data:text/javascript;base64,'+source.toString('base64'));
const memory = {buffer:new ArrayBuffer(1<<20)};
const writes = [], stages = [], copies = [], destroyed = [];
let bound, done;
const device = {
    limits:{maxBufferSize:1<<20,maxStorageBufferBindingSize:1<<19,maxTextureDimension2D:2048},
    lost:new Promise(()=>{}),addEventListener(){},
    createBindGroupLayout:({entries})=>{assert.equal(entries.length,8);return entries;},
    createPipelineLayout:x=>x,
    createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    createComputePipelineAsync:async({compute})=>compute.entryPoint,
    createBuffer:({size})=>({size,destroy(){destroyed.push(this);}}),
    createBindGroup:({entries})=>{bound=entries;return entries;},
    createCommandEncoder:()=>({
        beginComputePass:()=>({
            setPipeline(program){stages.push(program);},
            setBindGroup(i,b){assert.equal(i,0);assert.equal(b,bound);},
            dispatchWorkgroups(x,y){assert.equal(x,21);assert.equal(y,12);},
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
            assert.equal(o,0);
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
Object.defineProperty(globalThis,'navigator',{value:{gpu:{requestAdapter:async()=>adapter}}});

const host = {dataset:{}};
const player = graphics(()=>memory,host,'webgpu');
await player.prepare({tenon_shader:()=>0},()=>{});
assert.equal(player.api.graphics(),1);
const ptr=64;
const packet = new Uint32Array(memory.buffer,ptr,19);
packet.set([ptr+76,4096,8192,12288,16384,20000,3072,144,12,32,4,4092,161*90*16,192*90*4,161,90,192,2,4]);
async function frame(expected) {
    assert.equal(player.api.geometry(ptr),1);
    assert.equal(player.busy(true),true);
    assert.deepEqual(stages.splice(0),['raygen','resolve']);
    assert.deepEqual(copies.pop(),[768,161,90]);
    assert.deepEqual(writes.splice(0),expected);
    done();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(player.busy(true),false);
    assert.equal(host.dataset.completed,host.dataset.submitted);
}
const params=[[ptr+76,3072]], geometry=[[4096,144],[8192,12],[12288,32],[16384,4]];
await frame([...params,...geometry,[20000,4092]]);
await frame(params);
packet[17]++;
await frame([...params,...geometry]);
packet[18]++;
await frame([...params,[20000,4092]]);
packet[11]=4100;
await frame([...params,[20000,4100]]);
assert.equal(destroyed.length,1);
packet[11]=1<<20;
assert.throws(()=>player.api.geometry(ptr),/limits/);
const fallback = graphics(()=>memory,host,'auto');
await fallback.prepare({tenon_shader:()=>0},()=>{});
assert.equal(fallback.api.geometry(ptr),0);
assert.equal(host.dataset.renderer,'wasm-rt');
assert.ok(host.dataset.gpuMessage.includes('limits'));
