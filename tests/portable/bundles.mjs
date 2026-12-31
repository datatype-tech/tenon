/** Verify a complete scatter plan, partial reads, corrupt data and early rejection before handoff. */
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';

if(!globalThis.crypto)globalThis.crypto=webcrypto;
const source=readFileSync(new URL('../../portable/web/bundles.js',import.meta.url),'utf8');
const script=source.replace('import.meta.url',"'https://example.invalid/play/crossing/bundles.js'");
const {hydrate,unpackPlan}=await import('data:text/javascript;base64,'+Buffer.from(script).toString('base64'));
const expected=Uint8Array.of(4,3,8,12);
const id=createHash('sha256').update(expected).digest('hex');
const block=[id,4,[[7,3],[3,1]]];
const heap=new WebAssembly.Memory({initial:1});
const engine={memory:heap,tenon_arena:()=>4096,tenon_bundles:()=>16};
function plan(...blocks){
    const bytes=new Uint8Array(heap.buffer);
    bytes.fill(0);
    bytes.set(Buffer.from(JSON.stringify([32,blocks])),16);
    return new Uint8Array(heap.buffer,4096,32);
}
for(const bad of [[id,4,[[0,2]]],[id,4,[[-1,4]]],[id,4,[[5,3],[7,1]]],
    [id,4,[[29,4]]],['shard',4,[[0,4]]],[id,4194305,[[0,4194305]]]]){
    plan(bad);
    assert.throws(()=>unpackPlan(engine),/Tenon/);
}
plan(block,block);
assert.throws(()=>unpackPlan(engine),/overlap/);
assert.equal(await hydrate({},{}).then(()=>true),true);
const bar={value:0};
let requests=0,mode='valid';
globalThis.document={
    querySelector:selector=>selector.includes('meta')?{content:'../bundles/'}:bar,
    getElementById:()=>null
};
globalThis.fetch=async(url,{signal})=>{
    requests++;
    assert.equal(url.href,'https://example.invalid/play/bundles/'+id+'.tnb');
    assert(!signal.aborted);
    if(mode==='gone')return new Response(null,{status:404});
    return new Response(new ReadableStream({
        start(ctrl){
            ctrl.enqueue(expected.slice(0,1));
            if(mode!=='short')ctrl.enqueue(mode==='bad'?new Uint8Array(3):expected.slice(1));
            if(mode==='extra')ctrl.enqueue(new Uint8Array(2));
            ctrl.close();
        }
    }));
};
const data=plan(block,[id,4,[[16,4]]]);
const status={};
assert.equal(await hydrate(engine,status),engine);
assert.equal(requests,1);
assert.deepEqual(status,{assetBlocks:1,assetBytes:4});
assert.equal(bar.value,1);
assert.deepEqual([...data.subarray(7,10)],[4,3,8]);
assert.equal(data[3],12);
assert.deepEqual(data.subarray(16,20),expected);
assert.equal(data[6],0);
for(const [test,reason] of [['gone',/HTTP 404/],['short',/Incomplete/],['extra',/Oversized/],['bad',/checksum/]]){
    mode=test;
    const bytes=plan(block);
    await assert.rejects(hydrate(engine,{}),reason);
    assert.equal(bytes.some(x=>x!==0),false);
}
