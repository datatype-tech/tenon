import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {browser} from '../portable/chrome.mjs';

const [url,shots]=process.argv.slice(2);
await browser(false,async({call,script,errors})=>{
    const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
    const root='document.getElementById("viewer").contentDocument';
    async function until(expression) {
        for(let i=0;i<450;i++) {
            await wait(70);
            assert.deepEqual(errors,[]);
            if(await script('document.body?.classList.contains("failed")'))
                throw Error(await script('document.getElementById("status").textContent'));
            if(await script(expression)) return;
        }
        throw Error('Timeout waiting for '+expression);
    }
    async function shot(label) {
        if(!shots) return;
        const {data}=await call('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(shots+'-'+label+'.png',Buffer.from(data,'base64'));
    }
    async function revision(n) {
        await until('document.body?.dataset.revision==="'+n+'" && !document.body.classList.contains("busy")');
        await until(root+'.body.dataset.state==="ready"');
    }
    const click=id=>script('document.getElementById("'+id+'").click()');
    const focus=async name=>{
        assert.ok(await script('Array.from('+root+'.querySelectorAll(".node button span")).some(e=>{if(e.textContent!=="'+
            name+'")return false; e.click(); return true;})'));
        await script('self.frames[0].document.querySelector(".node.active")?.scrollIntoView({block:"center"})');
    };
    const field=name=>root+'.querySelector(\'input[name="'+name+'"]\')';
    await call('Page.enable');
    await call('Runtime.enable');
    await size(1440,900);
    await call('Page.navigate',{url});
    await revision(0);
    await focus('Lens');
    await shot('view');
    const original=await script(field('fov')+'.value');
    await script('(()=>{const i='+field('fov')+';i.value="31";i.dispatchEvent(new Event("input"));})()');
    await click('apply');await revision(1);
    assert.equal(await script(field('fov')+'.value'),'31');
    await shot('changed');
    await click('undo');await revision(2);
    assert.equal(await script(field('fov')+'.value'),original);
    await click('redo');await revision(3);
    await click('add');
    await script('document.getElementById("add-form").requestSubmit()');
    await revision(4);
    assert.equal(await script(root+'.querySelector("#author h3").textContent'),'box_1');
    await click('undo');await revision(5);
    const name=shots?'Statue_marble_bust_01':'Orb';
    await focus(name);
    const start=await script(field('pos.0')+'.valueAsNumber');
    async function drag(cancel) {
        const p=await script(`(()=>{
            const frame=document.getElementById('viewer'),box=frame.getBoundingClientRect();
            const axis=frame.contentDocument.querySelector('[data-axis=X]');
            const point=new DOMPoint(44,0).matrixTransform(axis.getScreenCTM());
            return {x:box.left+point.x,y:box.top+point.y};
        })()`);
        const send=(type,dx=0)=>call('Input.dispatchMouseEvent',{
            type,x:p.x+dx,y:p.y,button:'left',clickCount:1,modifiers:8,buttons:type==='mouseReleased'?0:1});
        await send('mousePressed');
        await send('mouseMoved',62);
        const value=await script(field('pos.0')+'.valueAsNumber');
        assert.ok(value>start && Number.isInteger(value*10),String(value));
        if(cancel) await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
        await send('mouseReleased',62);
        return value;
    }
    await drag(true);
    assert.equal(await script(field('pos.0')+'.valueAsNumber'),start);
    const moved=await drag(false);
    await revision(6);
    assert.equal(await script(field('pos.0')+'.valueAsNumber'),moved);
    await click('undo');await revision(7);
    assert.equal(await script(field('pos.0')+'.valueAsNumber'),start);
    await click('save');await revision(8);
    if(!shots) {
        const open=async()=>{
            await click('prefabs');
            await until('document.querySelector("#library").open');
        };
        await focus('Rack');await open();
        await script('document.getElementById("lib-create").requestSubmit()');
        await revision(9);
        await open();
        assert.equal(await script('document.querySelector("#lib-spawn [name=prefab]").value'),'Rack');
        await script('document.getElementById("lib-spawn").requestSubmit()');
        await revision(10);
        await open();
        assert.ok((await script('document.querySelector("#lib-items").textContent')).includes('Rack_1'));
        await click('lib-close');
        await click('undo');await revision(11);
        async function submit(id,values,next) {
            await open();
            await script('(()=>{ const form=document.getElementById("lib-'+id+'"); '+
                'for(const [key,value] of Object.entries('+JSON.stringify(values)+')) '+
                'form.elements[key].value=value;form.requestSubmit(); })()');
            await revision(next);
        }
        await submit('create',{source:'Block',key:'Tile'},12);
        await submit('spawn',{prefab:'Tile',parent:'Rack',instance:'InRack'},13);
        await submit('create',{source:'Rack',key:'Tray'},14);
        await submit('spawn',{prefab:'Tray',parent:'Game',instance:'SetA'},15);
        await script('self.confirm=()=>true;true');
        await submit('create',{source:'Orb',key:'Tile'},16);
        await open();
        assert.ok(await script('document.getElementById("lib-children").textContent.includes("可更新 Tile")'));
        await script('document.querySelector("#lib-children button:enabled").click()');
        await revision(17);
        await open();await click('lib-all');await revision(18);
        await open();
        await script('[...document.querySelectorAll("#lib-items button")].find(b=>b.textContent==="拆一层").click()');
        await revision(19);
        await open();
        assert.ok(await script('document.getElementById("lib-items").textContent.includes("SetA__InRack")'));
        await click('lib-close');
        for(let i=20;i<=23;i++) {await click('undo');await revision(i);}
        await size(390,844);await wait(130);
        assert.equal(await script('document.documentElement.scrollWidth'),390);
    }
    if(shots) {
        await focus('Arch0'); await shot('material');
        await focus(name);await shot('statue');
        await size(390,844); await wait(200);await shot('phone');
        assert.equal(await script('document.documentElement.scrollWidth'),390);
    }
    assert.ok(await script('document.getElementById("dirty").hidden'));
});
