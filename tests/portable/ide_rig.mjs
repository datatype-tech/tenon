import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Verify the engine result, undo boundaries and the actual on-canvas drag gesture. */
export async function testRig({click,script,evaluate,until,call,project}){
    const path='assets/Courier.rig.json'
    const original=await readFile(join(project,path),'utf8')
    const shot=async name=>{
        if(!process.env.TENON_EDITOR_SHOTS)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'rig-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const ready=()=>until('app.tab?.rig?.valid&&document.querySelector(".rig-stage")?.dataset.wanted==='+
        'document.querySelector(".rig-stage")?.dataset.serial&&!app.tab.rig.preview.busy',300)
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const change=(sel,val)=>script('((n)=>{n.value='+JSON.stringify(val)+';n.dispatchEvent(new Event("change"))})('+
        'document.querySelector('+JSON.stringify(sel)+'))')
    await resize(1536,978)
    try{
        await evaluate('await api.open("'+path+'")')
        await ready()
        await script('window.r=app.tab.rig;true')
        assert.equal(await script('r.pose.nodes.length'),52)
        assert.equal(await script('document.querySelectorAll("#side-tree [data-joint]").length'),52)
        await script('window.firstKey=document.querySelector(".rig-marks button");true')
        await click('[aria-label="播放姿势"]')
        await until('r.time>0.1')
        await click('[aria-label="暂停姿势"]')
        await ready()
        assert(await script('document.querySelector(".rig-marks button")===firstKey'))
        assert(await script('document.querySelector(\'[aria-label="播放姿势"]\').getAttribute("aria-pressed")==="false"'))
        await change('[aria-label="基础动画"]','Idle')
        await ready()
        await change('#rig-weight',1)
        await ready()
        await change('.rig-clock',.4)
        await ready()
        assert(await script('Math.hypot(...r.pose.nodes[r.pose.hints[0].tip].position.map((x,i)=>x-r.pose.hints[0].target[i]))<.0001'))
        const p=await evaluate('const m=await import("./rig-geometry.js");const c=document.querySelector(".rig-overlay");'+
            'const b=c.getBoundingClientRect(),p=m.projector(r.lens,b.width,b.height).screen(r.pose.hints[0].target);'+
            'return {x:b.x+p.x,y:b.y+p.y}')
        const move=(type,x,y,buttons)=>call('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount:1})
        await move('mousePressed',p.x,p.y,1)
        await move('mouseMoved',p.x-15,p.y-12,1)
        await move('mouseReleased',p.x-15,p.y-12,0)
        await until('r.data.controls[0].keys.length===4')
        await ready()
        assert.equal(await script('r.data.controls[0].keys[1].time'),.4)
        await script('edit.undo()')
        await until('r.data.controls[0].keys.length===3')
        await ready()
        await script('edit.undo(true)')
        await until('r.data.controls[0].keys.length===4')
        await ready()
        await shot('desktop')
        await click('[data-control="2"]')
        await change('#rig-weight',.9)
        await ready()
        assert(await script('r.pose.shapes.find(m=>m.name==="Smile").value>.5'))
        await click('[aria-label="选择重定向来源"]')
        await until('core.$("modal").open')
        await click('#modal [data-answer="yes"]')
        await until('!!r.data.transfer')
        await ready()
        await click('[aria-label="编辑通道映射"]')
        await until('core.$("modal").open')
        await change('#modal [aria-label="HandL"]','off')
        await shot('mapping')
        await click('#modal [data-answer="yes"]')
        await until('r.data.transfer.bones?.HandL===""')
        await ready()
        assert.equal(await script('r.pose.nodes.find(n=>n.name==="HandL").mapped'),-1)
        await click('.rig-tools [aria-label="添加骨骼控制"]')
        await until('core.$("modal").open')
        await change('#modal [aria-label="类型"]','turn')
        await change('#modal [aria-label="起始骨骼"]','Head')
        await click('#modal [data-answer="yes"]')
        await until('r.data.controls.length===4')
        await ready()
        await change('[aria-label="局部旋转 ° X"]',15)
        await ready()
        assert.equal(await script('r.data.controls[3].target[0]'),15)
        await resize(390,844)
        await until('document.querySelector(".rig-stage").clientWidth>300')
        assert(await script('document.querySelector(".rig-editor").scrollWidth<=390'))
        await shot('mobile')
        await evaluate('const save=await core.api("document?path=assets%2FCourier.rig.json");'+
            'if(save.text!=='+JSON.stringify(original)+')throw Error("preview overwrote disk")')
        await evaluate('await api.save(true)')
        const saved=JSON.parse(await readFile(join(project,path),'utf8'))
        assert.equal(saved.controls[3].target[0],15)
        assert.equal(saved.transfer.bones.HandL,'')
        await evaluate('edit.change(app.tab,{changes:{from:0,to:app.tab.cm.doc.length,insert:'+JSON.stringify(original)+'}});'+
            'await api.save(true)')
        console.log('Rig solve, projection, dragging, animation keys, undo, morph, retarget, mobile and save OK')
    }catch(error){
        await shot('failure')
        console.error(await script('JSON.stringify([app.tab?.path,app.logs.slice(-2),document.querySelector(".rig-pending")?.innerText])'))
        throw error
    }
}
