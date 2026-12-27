import assert from 'node:assert/strict';
import {batches} from '../../portable/web/batches.js';

const ptr = 28;
const memory = new ArrayBuffer(160000);
const params = new Float32Array(memory, ptr+32, 176*4);
params[51]=27;
const original = [-120,9,-3,36,-60,6];
params[55]=original.length;
new Int32Array(memory,ptr+32+params.byteLength+512*72*4,original.length).set(original);
let shader;
const calls = [];
const gl = {
    TRIANGLES:4, UNSIGNED_INT:5125,
    drawElements(type,count,format,offset) {
        assert.equal(type,4);
        assert.equal(format,5125);
        assert.ok(count>0);
        calls.push([shader,offset/4,count]);
    }
};
const variant = mask => [p => {
    assert.equal(p,params);
    shader = 's'+mask;
}, (p,phase) => {
    assert.equal(p,params);
    shader = phase+'/'+mask;
}];
const submit = batches(gl,memory,ptr,params,variant);
submit(-1,0,234);
assert.deepEqual(calls.splice(0),[
    ['s0',0,120],['s27',120,9],['s0',129,3],['s27',132,36],['s0',168,60],['s27',228,6]
]);
submit(1,0,132);
submit(2,0,0);
assert.deepEqual(calls.splice(0),[['1/0',0,120],['1/27',120,9],['1/0',129,3]]);
submit(3,132,102);
assert.deepEqual(calls.splice(0),[['3/27',132,36],['3/0',168,60],['3/27',228,6]]);
submit(3,126,12);
assert.deepEqual(calls.splice(0),[['3/27',126,3],['3/0',129,3],['3/27',132,6]]);
params[55]=0;
batches(gl,memory,ptr,params,variant)(0,0,234);
assert.deepEqual(calls.splice(0),[['0/27',0,234]]);
