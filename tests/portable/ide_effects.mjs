import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Exercise the workbench and the native renderer. Verify that only Save edits the original. */
export async function testEffects({click,script,evaluate,until,call,project,errors}){
    const path='assets/Arc.tnfx'
    const original=await readFile(join(project,path),'utf8')
    async function shot(name){
        if(!process.env.TENON_EDITOR_SHOTS)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'fx-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const ready=()=>until('app.tab?.fx?.valid&&document.querySelector(".fx-stage")?.dataset.ready==="true"',330)
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const change=(sel,val)=>script('((n)=>{n.value='+JSON.stringify(val)+';n.dispatchEvent(new Event("change"))})('+
        'document.querySelector('+JSON.stringify(sel)+'))')
    const input=(title,x)=>change('[aria-label="'+title+'"]',x)
    const move=(type,x,y,buttons)=>call('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount:1})
    await resize(1536,978)
    try{
        await evaluate('await api.open("'+path+'")')
        await ready()
        console.log('Particle preview',await script('document.querySelector(".fx-viewport").dataset.renderer'))
        await script('window.v=app.tab.fx;true')
        assert.equal(await script('document.querySelectorAll(".fx-track").length'),4)
        assert.equal(await script('document.querySelectorAll("[data-emitter]").length'),5)
        await input('粒子时间（秒）',1.6)
        await until('document.querySelector(".fx-stage").dataset.tick==="192"')
        assert(await script('document.querySelector(".fx-info").textContent.includes("151 / 512")'))
        await shot('desktop')
        await click('[aria-label="播放粒子"]')
        await until('v.time>1.68')
        await click('[aria-label="暂停粒子"]')
        await input('粒子时间（秒）',.64)
        const p=await evaluate('const m=await import("./rig-geometry.js"),k=await import("./fx-keys.js");'+
            'const rect=document.querySelector(".fx-viewport").getBoundingClientRect();'+
            'const xy=m.projector(v.camera,rect.width,rect.height).screen(k.valueAt(v.data.emitters[0],v.time).offset);'+
            'return {x:xy.x+rect.left,y:xy.y+rect.top}')
        await move('mousePressed',p.x,p.y,1)
        await move('mouseMoved',p.x+35,p.y-58,1)
        await move('mouseReleased',p.x+35,p.y-58,0)
        await until('v.data.emitters[0].keys.length===5')
        await ready()
        assert.equal(await script('v.data.emitters[0].keys[1].time'),.64)
        assert(await script('v.data.emitters[0].keys[1].offset[1]>.1'))
        await input('帧发射率',84)
        await until('v.data.emitters[0].keys[1].rate===84')
        await ready()
        await script('edit.undo()')
        await until('v.data.emitters[0].keys[1].rate!==84')
        await script('edit.undo(true)')
        await until('v.data.emitters[0].keys[1].rate===84')
        await ready()
        await input('名称','Flares')
        await until('v.data.emitters[1].source==="Flares"')
        await ready()
        await click('[aria-label="光追快照"]')
        await until('document.querySelector(".fx-result")?.naturalWidth===640',480)
        await shot('trace')
        await click('.fx-result')
        await click('[data-emitter="1"]')
        await until('v.selected===1')
        await input('突发数量',4)
        await until('v.data.emitters[1].burst===4')
        await ready()
        await click('.fx-tools [aria-label="添加发射器"]')
        await until('document.querySelectorAll("#modal .choice").length===5')
        await click('#modal .choice:last-child')
        await until('v.data.emitters.length===5')
        await ready()
        await resize(390,844)
        await until('document.querySelector(".fx-stage").clientWidth>300')
        assert(await script('document.querySelector(".fx-editor").scrollWidth<=390'))
        await shot('mobile')
        assert.equal(await readFile(join(project,path),'utf8'),original)
        await evaluate('await api.save(true)')
        assert.equal(JSON.parse(await readFile(join(project,path),'utf8')).emitters[1].burst,4)
        await evaluate('await api.open("assets/Stage.tnm","visual")')
        await until('app.scene?.path==="assets/Stage.tnm"')
        await resize(1440,930)
        await evaluate('await api.addEffect("'+path+'","Game",[0,.58,0])')
        await until('core.textOf(app.tab).includes("type=effect")&&app.scene?.nodes.some(x=>x.name==="Arc")')
        await evaluate('await api.open("'+path+'","visual")')
        await ready()
        assert.equal(await script('app.tab.fx.data.emitters.length'),5)
        await evaluate('edit.change(app.tab,{changes:{from:0,to:app.tab.cm.doc.length,insert:'+JSON.stringify(original)+'}});'+
            'await api.save(false,app.tab)')
        assert.deepEqual(errors,[])
        console.log('Particle tracks, dragging, events, native preview, undo, placement, mobile and save OK')
    }catch(error){
        await shot('failure')
        console.error(await script('JSON.stringify([app.tab?.path,app.logs.slice(-3),document.querySelector(".fx-state")?.innerText])'))
        throw error
    }
}
