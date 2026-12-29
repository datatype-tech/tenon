import assert from 'node:assert/strict';

export async function adapterTests({acquire}) {
    const waits = [], devices = [];
    let count = 0, destroyed = 0;
    const wait = async value => waits.push(value);
    const gpu = {requestAdapter: async () => {
        const attempt = ++count;
        return {
            info:{isFallbackAdapter:false},
            features:new Set(['timestamp-query']),
            async requestDevice({requiredFeatures}) {
                devices.push(requiredFeatures);
                if (attempt === 1) throw new DOMException('expired instance','OperationError');
                return {destroy(){ destroyed++; }, lost: attempt === 2 ? Promise.resolve({message:'gone'}) : new Promise(()=>{})};
            }
        };
    }};
    const ready = await acquire(gpu,()=>false,wait);
    assert.deepEqual(devices,[['timestamp-query'],[],[]]);
    assert.deepEqual(waits,[100,300]);
    assert.equal(ready.retries,2);
    assert.equal(ready.software,false);
    assert.equal(destroyed,1);
    let stop = false;
    const cancel = {requestAdapter:async()=>({requestDevice:async()=>{
        stop = true;
        return {destroy(){ destroyed++; }, lost:new Promise(()=>{})};
    }})};
    assert.equal(await acquire(cancel,()=>stop,wait),undefined);
    assert.equal(destroyed,2);
    await assert.rejects(acquire({requestAdapter:async()=>{
        throw new DOMException('Denied','NotAllowedError');
    }},()=>false,wait),/Denied/);
    assert.deepEqual(waits,[100,300]);
}
