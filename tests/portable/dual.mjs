/** Verify gestures through the Wasm game and its recording, including a
 * second finger that starts on the movement side after a camera drag begins. */
import {browser} from './chrome.mjs';
import {previewServer} from './preview-server.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

const server = await previewServer(process.argv[2]);
try {
    const base = server.url;
    await browser(false, async ({call,script,errors})=>{
        for(const name of ['Page','Runtime','Log']) await call(name+'.enable');
        await call('Emulation.setDeviceMetricsOverride',{width:784,height:398,deviceScaleFactor:1,mobile:true});
        await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
        const query='?width=320&rays=96&fx=0&ticks=50&record=1&debug=1&no-audio=1&renderer=software';
        await call('Page.navigate',{url:base+query});
        const data=()=>script('({...document.querySelector("canvas")?.dataset})');
        const until=async ok=>{
            let d;
            for(let i=0;i<700;i++) {
                await wait(25);
                assert.deepEqual(errors,[]);
                d=await data();
                if(d.state==='error') throw new Error(await script('document.body.innerText'));
                if(ok(d)) return d;
            }
            throw new Error(JSON.stringify(d));
        };
        const key=async(code,type)=>call('Input.dispatchKeyEvent',{type,code});
        const tap=async code=>{ await key(code,'keyDown'); await key(code,'keyUp'); };
        const inputs={};
        const step=async name=>{
            const start=+(await data()).ticks;
            await tap('F7');
            inputs[name]=await until(d=>+d.ticks===start+1);
        };
        const canvas=await until(d=>+d.frames>=2);
        assert.equal(canvas.orbit,'2');
        await tap('F6');
        await wait(80);
        const rect=await script('document.querySelector("canvas").getBoundingClientRect().toJSON()');
        const finger=(id,x,y)=>({id,x:rect.x+x*rect.width,y:rect.y+y*rect.height});
        const touch=(type,...touchPoints)=>call('Input.dispatchTouchEvent',{type,touchPoints});
        const a=finger(1,.66,.5), b=finger(2,.46,.52);
        const c=finger(1,.69,.46), d=finger(2,.52,.40);
        await touch('touchStart',a);
        await touch('touchStart',a,b);
        await touch('touchMove',c,d);
        await step('drag');
        assert.equal(await script('document.querySelector(".tenon-stick")?.hidden'),false);
        const fire=await script(`(() => {
            const r=document.querySelector('#tenon-player .primary').getBoundingClientRect();
            return {x:r.x+r.width/2,y:r.y+r.height/2,id:3};
        })()`);
        await touch('touchStart',c,d,fire);
        await step('fire');
        await touch('touchCancel');
        await step('cancel');
        assert.equal(await script('document.querySelector(".tenon-stick").hidden'),true);
        await key('KeyW','keyDown');
        await key('KeyQ','keyDown');
        await step('keys');
        await key('KeyW','keyUp');
        await key('KeyQ','keyUp');
        await script(`(()=>{
            const pad={mapping:'standard',id:'DualSense Wireless Controller (054c:0ce6)',
                connected:true,axes:[-.5,-.6,.7,.8],buttons:[]};
            window.testPad=pad;
            Object.defineProperty(navigator,'getGamepads',{value:()=>[null,pad]});
            document.querySelector('canvas').focus();
        })()`);
        await step('pad');
        await script('testPad.connected=false');
        await step('unplug');
        await tap('Tab');
        await step('first');
        await tap('Enter');
        await step('dash');
        await step('once');
        for(const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,code:'Tab',key:'Tab',modifiers:8});
        await step('reverse');
        await tap('Space');
        await step('jump');
        await tap('ArrowRight');
        await step('right');
        await tap('Enter');
        await step('again');
        await tap('Backspace');
        await step('back');
        await key('KeyW','keyDown');
        await step('resume');
        await key('KeyW','keyUp');
        await script('testPad.connected=true;testPad.axes.fill(0)');
        for (const [button,name] of [[8,'view'],[0,'accept'],[-1,'released'],[14,'left'],[0,'south'],[1,'circle'],[1,'held'],[-1,'neutral']]) {
            await script('testPad.buttons=[];testPad.buttons['+button+']={pressed:true}');
            await step(name);
        }
        await script('testPad.connected=false');
        await tap('F6');
        await until(d=>d.state==='complete');
        assert.equal(inputs.drag.input,'touch');
        assert.equal(inputs.keys.input,'keyboard');
        assert.equal(inputs.pad.input,'playstation');
        const tape=await script('localStorage.getItem(Object.keys(localStorage).find(k=>k.endsWith("replay.tnr")))');
        const [header,,...runs]=tape.trim().split('\n');
        assert.equal(header,'TENON 5 60');
        const commands=[];
        for(const row of runs) {
            const [event,look]=row.split(' ').map(Number);
            const run=Math.floor(event/256), code=run%16646400, pair=(look+32512)%65025;
            const axes=[code%255-127,Math.floor(code/255)%255-127,pair%255-127,
                Math.floor(pair/255)-127,Math.floor(code/65025)];
            for(let i=0;i<Math.floor(run/16646400);i++) commands.push(axes);
        }
        const read=Object.fromEntries(Object.entries(inputs).map(([k,d])=>[k,commands[d.ticks-1]]));
        console.log('Bid dual-stick',read);
        assert.equal(commands.length,50);
        assert.ok(read.drag.slice(0,4).every(n=>n>50) && read.drag[4]===0);
        assert.ok(read.fire[0]>50 && read.fire[1]>50 && read.fire[4]===2);
        assert.deepEqual(read.cancel,[0,0,0,0,0]);
        assert.deepEqual(read.keys,[0,127,-127,0,0]);
        assert.deepEqual(read.pad,[-51,66,81,-96,0]);
        assert.deepEqual(read.unplug,[0,0,0,0,0]);
        for(const name of ['first','once','reverse','right','back'])assert.deepEqual(read[name],[0,0,0,0,0],name);
        assert.deepEqual(read.dash,[0,0,0,0,4]);
        assert.deepEqual(read.again,read.dash);
        assert.deepEqual(read.jump,[0,0,0,0,1]);
        assert.deepEqual(read.accept,read.dash);
        assert.deepEqual(read.south,read.jump);
        for(const name of ['view','released','left','circle','held','neutral'])assert.deepEqual(read[name],[0,0,0,0,0],name);
        assert.deepEqual(read.resume,[0,127,0,0,0]);
        await script('document.getElementById("tapes").click()');
        assert.equal(await script('document.getElementById("seek").max'),'50');
    });
} finally {
    server.close();
}
