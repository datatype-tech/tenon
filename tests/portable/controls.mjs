// Simulate many inputs in a single display interval, with and without
// explicit polling while the GPU is busy.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../../portable/web/'+name+'.js',import.meta.url));
const pad = 'data:text/javascript;base64,' + read('gamepad').toString('base64');
const dual = 'data:text/javascript;base64,' + read('dual').toString('base64');
const source = read('controls').toString().replace('./gamepad.js', pad).replace('./dual.js',dual);
const {controls} = await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const canvas = Object.assign(new EventTarget(), {
    width:480, height:270, dataset:{orbit:'1'}, focus(){}, setPointerCapture(){},
    getBoundingClientRect:()=>({width:960,height:540,left:20,top:40})
});
const full = {};
globalThis.window = Object.assign(new EventTarget(),{matchMedia:()=>({matches:false})});
globalThis.document = Object.assign(new EventTarget(),{
    documentElement:{classList:{contains:()=>false}},
    hasFocus:()=>true, querySelectorAll:()=>[],querySelector:q=>q==='#fullscreen'?full:null
});
let connected;
Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>connected}});
const {sample, keep, remap, bind, rumble} = controls(canvas, ()=>{});
const values = new Int32Array(17);
function next(skip=false) {
    sample(values,0,skip);
    assert.equal(values[10],+skip);
    return Array.from(values.slice(0,10));
}
function emit(target,type,props) {
    target.dispatchEvent(Object.assign(new Event(type),props));
}
function tap(x,y,pointerType='mouse') {
    for(const type of ['pointermove','pointerdown','pointerup','pointerleave'])
        emit(canvas,type,{pointerId:1,pointerType,button:0,clientX:x*2+20,clientY:y*2+40});
}
function key(code) {
    for(const type of ['keydown','keyup']) emit(window,type,{code});
}
const click = 32768|65536|32;
tap(88,30);
tap(20,80,'touch');
key('KeyP');
keep();
tap(14,17);
keep();
assert.deepEqual(next(true),[0,click,88,30,0,0,2,0,88,30]);
assert.deepEqual(next(),[0,click,20,80,0,0,1,0,20,80]);
assert.deepEqual(next().slice(0,4),[0,512,-1,-1]);
assert.deepEqual(next().slice(0,4),[0,click,14,17]);
assert.deepEqual(next().slice(0,4),[0,0,-1,-1]);

key('KeyA');
key('KeyD');
key('KeyK');
assert.equal(next()[1],1);
assert.equal(next()[1],2);
assert.equal(next()[1],64);
// A chord should stay simultaneous.
for(const code of ['KeyA','Space']) emit(window,'keydown',{code});
assert.deepEqual(next().slice(0,2),[17,17]);
emit(window,'blur');
assert.deepEqual(next().slice(0,2),[0,0]);

connected = [{id:'DualSense Wireless Controller',axes:[0,0,0,0],buttons:[{pressed:true}]}];
keep();
connected = [];
keep();
assert.equal(next()[6],3);
assert.deepEqual(next().slice(0,2),[0,0]);
for(let i=0;i<80;i++) tap(i,4);
keep();
assert.equal(next()[2],16);
emit(window,'blur');
assert.deepEqual(next().slice(0,4),[0,0,-1,-1]);

tap(22,37);
keep();
tap(55,93,'touch');
remap(2,3);
assert.deepEqual(next(),[0,click,45,112,0,0,2,0,45,112]);
assert.deepEqual(next(),[0,click,111,280,0,0,1,0,111,280]);
assert.deepEqual(next().slice(0,4),[0,0,-1,-1]);

assert.equal(bind('F3',16),0);
for(const [source,mask] of [['A',0],['Z',1],['W',128],['Shift',16],['2',32],['MouseRight',32],
    ['PadCircle',64],['PadSquare',1024],['PadL1',2048],['PadR2',16]]) assert.equal(bind(source,mask),1);
canvas.dataset.orbit = '1';
for(const [code,value] of [['KeyA',0],['KeyZ',1],['KeyW',128],['ShiftLeft',16],['Digit2',32]]){
    key(code);
    assert.equal(next()[1],value,code);
}
for(const type of ['pointerdown','pointerup'])
    emit(canvas,type,{pointerId:7,pointerType:'mouse',button:2,clientX:120,clientY:120});
assert.equal(next()[1],32); // Rebinding secondary to fire must not send a primary release.
tap(3,5);
assert.equal(next()[1],click);
const physical = {id:'DualSense Wireless Controller',axes:[0,0,0,0],buttons:[]};
connected = [physical];
for(const i of [1,2,4,7]) physical.buttons[i]={pressed:true};
assert.equal(next()[1],4096|64|1024|2048|16);
physical.mapping = '';
physical.axes = [0,0,0,0,0,0];
physical.buttons = [];
next();
physical.buttons[0] = {pressed:true};
assert.equal(next()[1],1024);

const pulses = [], stopped = [];
function motor(index) {
    return {
        effects:['dual-rumble'],
        playEffect(type,data){ pulses.push([index,type,data]); return Promise.resolve('complete'); },
        reset(){ stopped.push(index); return Promise.resolve('complete'); }
    };
}
physical.vibrationActuator = motor(0);
next();
assert.equal(rumble(65535,32768,80),1);
assert.deepEqual(pulses[0],[0,'dual-rumble',{
    duration:80,startDelay:0,strongMagnitude:1,weakMagnitude:32768/65535
}]);
assert.equal(rumble(1,2,1001),0);
assert.equal(rumble(-1,2,50),0);
physical.buttons = [];
next();
assert.equal(rumble(5,120,80),1);
const second = {id:'Standard',mapping:'standard',axes:[],buttons:[{pressed:true}],vibrationActuator:motor(1)};
connected.push(second);
next();
assert.deepEqual(stopped,[0]);
rumble(1,2,3);
assert.equal(pulses.at(-1)[0],1);
second.connected = false;
next();
assert.deepEqual(stopped,[0,1]);
assert.equal(rumble(300,600,12),0);
physical.buttons[0]={pressed:true};
next();
rumble(1,2,3);
window.dispatchEvent(new Event('blur'));
assert.deepEqual(stopped,[0,1,0]);
assert.equal(rumble(1,2,3),0);
next();
physical.vibrationActuator.playEffect = ()=>Promise.reject(new Error('Controller denied'));
rumble(1,2,3);
await new Promise(r=>setTimeout(r,0));
physical.vibrationActuator.playEffect = ()=>{ throw new Error('Unavailable'); };
assert.equal(rumble(1,2,3),0);
physical.vibrationActuator = null;
next();
assert.equal(rumble(1,2,3),0);

// The thumb contact must survive right-hand looking, an action and a release.
canvas.dataset.orbit='2';
connected=[];
const send=(type,id,x,y)=>emit(canvas,type,{pointerType:'touch',pointerId:id,button:0,clientX:x,clientY:y});
send('pointerdown',7,672,171);
send('pointerdown',2,165,230);
send('pointermove',2,245,170);
send('pointermove',7,705,160);
key('KeyJ');
const both=next();
assert.deepEqual(both.slice(0,6),[0,32768|32,342,60,26214,0]);
assert.equal(values[11],19660);
send('pointerup',7,710,150);
assert.equal(next()[1],65536);
assert.equal(values[11],19660);
emit(window,'keydown',{code:'KeyE'});
next();
assert.equal(values[12],32767);
emit(window,'keyup',{code:'KeyE'});
send('pointercancel',2,245,170);
next();
assert.deepEqual(Array.from(values.slice(11,13)),[0,0]);
document.pointerLockElement=canvas;
emit(document,'pointerlockchange');
emit(canvas,'pointermove',{pointerId:9,pointerType:'mouse',movementX:27,movementY:-54});
next();
assert.deepEqual(Array.from(values.slice(13)),[3277,6554,1,1]);
next();
assert.deepEqual(Array.from(values.slice(13)),[0,0,0,1]);
document.pointerLockElement=null;
send('pointerdown',3,75,150);
send('pointermove',3,75,75);
emit(canvas,'tenonmenu');
next();
assert.deepEqual(Array.from(values.slice(11)),[0,0,0,0,1,0]);
canvas.dataset.menu='1';
tap(50,40,'touch');
assert.equal(next()[1],32768|65536);

const {duration}=await import('data:text/javascript;base64,'+read('replays').toString('base64'));
assert.equal(duration('TENON 5 60 INTRO\n-\n4269793280 65024\r\n'),1);
for(const tail of ['','5 3',' 0','65025','01 ','-1']) assert.throws(
    ()=>duration('TENON 5 60\n-\n4269793280 '+tail+'\n'));
assert.throws(()=>duration('TENON 3 60\n4269793280 42\n'));
