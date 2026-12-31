import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {meshStream} from '../../portable/web/stream.js';

/** Drive the same synchronous host import used from Wasm. It must re-read
 * the memory buffer after a grow, including when a fetch is in flight. */
const mem = new WebAssembly.Memory({initial:1});
const inline = new Map(), store = new Map();
globalThis.document = {getElementById:key=>inline.get(key)};
function address(id) {
    const block = Buffer.alloc(65536,id);
    const hash = createHash('sha256').update(block).digest();
    new Uint8Array(mem.buffer,0,32).set(hash);
    store.set('pages/'+hash.toString('hex')+'.tpg',block);
    return hash.toString('hex');
}
let fetches = 0;
let deliver = name => new Response(store.get(name));
globalThis.fetch = async name => {
    fetches++;
    return deliver(name);
};
const stream = meshStream(()=>mem);
const read = id => {
    address(id);
    return stream.meshBlock(0,11,500,32);
};
async function drain() {
    /** Digest verification finishes on a worker. An arbitrary number of
     * setImmediate turns can finish first on a busy build machine. */
    const deadline = performance.now() + 5000;
    while (stream.busy() && performance.now() < deadline) await wait(1);
    assert.ok(!stream.busy(), 'Pending mesh blocks: ' + JSON.stringify(stream.stats()));
}
assert.equal(stream.stats(),undefined);
assert.equal(read(3),0);
assert.equal(read(3),0);
assert.equal(fetches,1);
mem.grow(1);
await drain();
assert.equal(read(3),1);
assert.equal(new Uint8Array(mem.buffer)[512],3);
assert.equal(stream.meshBlock(0,65530,500,32),-1);
for (let i=4;i<12;i++) assert.equal(read(i),0);
assert.equal(stream.stats().pending,4);
await drain();
for (let i=8;i<68;i++) {
    assert.equal(read(i),0);
    await drain();
    assert.equal(read(i),1);
}
assert.equal(stream.stats().evicted,1);
assert.equal(stream.stats().bytes,stream.stats().limit);
assert.equal(read(3),0);
await drain();
const warn = console.warn;
console.warn = ()=>{};
try {
    const broken = [new Response(null,{status:404}),new Response(new Uint8Array(65537))];
    if (globalThis.crypto?.subtle) broken.push(new Response(new Uint8Array(4096)));
    let id=90;
    for (const response of broken) {
        deliver = () => response;
        assert.equal(read(id),0);
        await drain();
        const before = fetches;
        assert.equal(read(id++),0);
        assert.equal(fetches,before);
    }
    assert.equal(stream.stats().failed,broken.length);
} finally { console.warn=warn; }

const key = address(102);
const before = fetches;
inline.set('tenon-block-'+key,{textContent:Buffer.alloc(65536,102).toString('base64')});
assert.equal(read(102),1);
assert.equal(new Uint8Array(mem.buffer)[512],102);
assert.equal(fetches,before);
console.log(stream.stats());

/** A region can fill the next window in one tick, even if the Wasm heap
 * moves before the first request completes. Non-prefetch misses stay bounded. */
deliver = name => new Response(store.get(name));
const hint = id => {
    address(id);
    return stream.meshBlock(0,0,0,0);
};
const beforeBatch = fetches;
for(let i=110;i<132;i++) {
    assert.equal(hint(i),0);
    assert.equal(hint(i),0);
}
assert.equal(fetches-beforeBatch,4);
assert.equal(stream.stats().pending,4);
assert.equal(stream.stats().queued,12);
mem.grow(1);
await drain();
assert.equal(fetches-beforeBatch,16);
assert.equal(stream.stats().queued,0);
for(let i=110;i<126;i++) {
    assert.equal(read(i),1);
    assert.equal(new Uint8Array(mem.buffer)[512],i);
}

/** A late response cannot repopulate the cache after the game has ended. */
const pending=[];
globalThis.fetch = (_,opts) => new Promise(resolve=>pending.push({resolve,signal:opts.signal}));
for(let i=150;i<160;i++) assert.equal(hint(i),0);
assert.equal(stream.stats().queued,6);
const failed=stream.stats().failed;
assert.equal(stream.busy(),true);
stream.finish();
assert.equal(stream.stats().queued,0);
for(const [i,{resolve,signal}] of pending.entries()){
    assert.equal(signal.aborted,true);
    resolve(new Response(Buffer.alloc(65536,150+i)));
}
await drain();
assert.equal(stream.stats().failed,failed);
assert.equal(pending.length,4);
assert.equal(stream.stats().cached,0);
assert.equal(stream.stats().bytes,0);
assert.equal(read(102),-1);
