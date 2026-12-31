/** Drive the same frame scheduler as the exported player. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const file = new URL('../../portable/web/clock.js', import.meta.url);
const {clock,cadence} = await import('data:text/javascript;base64,'+readFileSync(file).toString('base64'));

const rate = cadence();
assert.equal(rate.fps(),0);
rate.complete('webgpu',5);
rate.complete('webgpu',205);
assert.equal(rate.fps(),5);
rate.complete('wasm-rt',207);
assert.equal(rate.fps(),0);
for (let i=0;i<40;i++) rate.complete('wasm-rt',300+i*20);
assert.equal(rate.fps(),50);
rate.reset();
assert.equal(rate.fps(),0);

let visibility, paused = false, next = false, flight = 0, photo = false, kept = 0;
globalThis.document = {
    hidden:false,
    addEventListener(type,callback) {
        assert.equal(type,'visibilitychange');
        visibility = callback;
    }
};
function setup(limit = 0, stride = 0) {
    const gpu = {busy: drain => flight >= (drain ? 1 : 2)};
    const monitor = {
        skip:()=>paused && !next, frozen:()=>paused,
        stepping(){ const step = next; next = false; return step; }
    };
    return clock(gpu, monitor, {active:()=>photo}, ()=>kept++, limit, stride);
}
const live = setup();
assert.deepEqual(live(0,0,false),{steps:1,skip:false});
assert.equal(live(8,1,false),null);
flight = 2;
assert.deepEqual(live(17,1,false),{steps:1,skip:true});
assert.deepEqual(live(67,2,false),{steps:3,skip:true});
assert.equal(kept,0);
flight = 1;
assert.deepEqual(live(84,5,false),{steps:1,skip:false});
/** Avoid runaway catch-up on sleep, photo mode, a hidden tab or pause. */
assert.deepEqual(live(1000,6,false),{steps:8,skip:false});
document.hidden = true;
visibility();
assert.equal(live(2000,14,false),null);
document.hidden = false;
visibility();
assert.deepEqual(live(3000,14,false),{steps:1,skip:false});
photo = true;
assert.equal(live(3017,15,false),null);
photo = false;
assert.deepEqual(live(4000,15,false),{steps:1,skip:false});
paused = true;
assert.equal(live(4020,16,false),null);
next = true;
flight = 2;
assert.equal(live(5000,16,false),null);
assert.equal(next,true);
flight = 0;
assert.deepEqual(live(5017,16,false),{steps:1,skip:false});
assert.equal(live(5034,17,false),null);

paused = false;
const fixed = setup(19,10);
assert.deepEqual(fixed(0,0,true),{steps:0,skip:false});
assert.deepEqual(fixed(15,0,false),{steps:10,skip:false});
flight = 2;
assert.equal(fixed(33,10,false),null);
assert.equal(kept,1);
assert.equal(fixed(50,10,true),null);
assert.equal(kept,1);
flight = 1;
assert.deepEqual(fixed(2000,10,false),{steps:9,skip:false});
assert.equal(fixed(2017,19,false),null);
assert.equal(kept,1);
flight = 0;
assert.deepEqual(fixed(3000,19,false),{steps:0,skip:false});

/** Reallocation must wait for both presentation slots, without freezing input. */
const resize = setup();
flight = 1;
assert.deepEqual(resize(0,0,false,true),{steps:1,skip:true});
flight = 0;
assert.deepEqual(resize(17,1,false,true),{steps:1,skip:false});
