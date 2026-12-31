import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

/** Inject real browser gestures and read the resulting Bid replay, not the
 * intermediate button state. Pause the simulation to control tick boundaries. */
export async function gestures({call,script,load,result,capture}) {
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    await load(800,361,'?width=320&rays=96&ticks=30&record=1&debug=1&no-audio=1&renderer=software',1);
    const key = (code,type) => call('Input.dispatchKeyEvent',{type,code});
    const tapKey = async code => { await key(code,'keyDown'); await key(code,'keyUp'); };
    const data = () => script('({...document.querySelector("canvas").dataset})');
    const click = id => script('document.getElementById("'+id+'").click()');
    await tapKey('F6');
    const start=await data();
    assert.equal(start.orbit,'1');
    assert.equal(start.input,'touch');
    {
        await click('fullscreen');
        await wait(250);
        await click('tools');
        await click('options');
        const panel=await script('document.querySelector("#display").getBoundingClientRect().toJSON()');
        assert.ok(panel.width>180 && panel.x>=0 && panel.bottom<=361,JSON.stringify(panel));
        await capture('fullscreen-menu');
        await click('tools');
        await click('fullscreen');
        await wait(180);
    }
    const step = async () => {
        const tick=+(await data()).ticks;
        await tapKey('F7');
        for (let i=0;i<160;i++) {
            const now=await data();
            if (+now.ticks===tick+1) return now;
            await wait(30);
        }
        throw new Error('Did not step after tick '+tick);
    };
    const rect = await script('document.querySelector("canvas").getBoundingClientRect().toJSON()');
    const x = rect.x+rect.width*.59, y=rect.y+rect.height*.62;
    const touch = (type,...touchPoints) => call('Input.dispatchTouchEvent',{type,touchPoints});
    const marks = {};
    await touch('touchStart',{x,y,id:1});
    await touch('touchMove',{x:x+84,y:y-35,id:1});
    marks.drag=await step();
    await touch('touchEnd');
    marks.release=await step();
    await touch('touchStart',{x,y,id:1});
    await touch('touchEnd');
    marks.tap=await step();
    const buttons=await script(`['[data-key="1"]','.primary'].map((q,id)=>{
        const r=document.querySelector(q).getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2,id:id+1};
    })`);
    await touch('touchStart',...buttons);
    marks.pair=await step();
    await touch('touchCancel');
    marks.cancel=await step();
    await key('KeyW','keyDown');
    marks.keys=await step();
    await key('KeyW','keyUp');
    await call('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaY:120,deltaX:0});
    await wait(80);
    marks.wheel=await step();
    await script(`(() => {
        const ps={mapping:'standard',id:'DualSense Wireless Controller (054c:0ce6)',connected:true,
            axes:[.68,0,0,-.71],buttons:[{pressed:true}]};
        window.testPad=ps;
        Object.defineProperty(navigator,'getGamepads',{value:()=>[null,null,ps]});
        document.querySelector('canvas').focus();
    })()`);
    marks.ps=await step();
    await script('window.testPad.connected=false');
    marks.disconnect=await step();
    assert.equal(marks.keys.input,'keyboard');
    assert.equal(marks.wheel.input,'mouse');
    assert.equal(marks.ps.input,'playstation');
    assert.notEqual(marks.disconnect.input,'playstation');
    await tapKey('F6');
    await result();
    const tape=await script('localStorage.getItem(Object.keys(localStorage).find(k=>k.endsWith("replay.tnr")))');
    const [header,...runs]=tape.trim().split('\n');
    const commands=[];
    if (header.startsWith('TENON 4')) runs.shift();
    for (const line of runs) {
        const run=Math.floor(Number(line)/(/^TENON [34]/.test(header)?256:1));
        const n=run%16646400;
        const input={x:n%255-127,y:Math.floor(n/255)%255-127,jump:!!(Math.floor(n/65025)%2)};
        for(let i=0;i<Math.floor(run/16646400);i++) commands.push(input);
    }
    const c=Object.fromEntries(Object.entries(marks).map(([key,d])=>[key,commands[d.ticks-1]]));
    console.log('Orbit commands',c);
    assert.equal(commands.length,30);
    assert.ok(c.drag.x>75 && c.drag.y>20 && !c.drag.jump);
    assert.deepEqual(c.release,{x:0,y:0,jump:false});
    assert.deepEqual(c.tap,{x:0,y:0,jump:true});
    assert.deepEqual(c.pair,{x:-127,y:0,jump:true});
    assert.deepEqual(c.cancel,c.release);
    assert.deepEqual(c.keys,{x:0,y:127,jump:false});
    assert.deepEqual(c.wheel,{x:0,y:-127,jump:false});
    assert.ok(c.ps.x>60 && c.ps.x<110 && c.ps.y>60 && c.ps.jump);
    assert.equal(c.disconnect.x,0);
    assert.equal(c.disconnect.jump,false);
    await call('Emulation.setTouchEmulationEnabled',{enabled:false});
}
