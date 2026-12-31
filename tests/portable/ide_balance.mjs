import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Exercise all four goals through the running IDE and the engine's own pose evaluator. */
export async function testBalance({click,script,evaluate,until,call,project,errors}){
    const path='assets/Balance.rig.json',file=join(project,path)
    const original=await readFile(file,'utf8')
    const shot=async name=>{
        if(!process.env.TENON_EDITOR_SHOTS)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'balance-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const ready=()=>until('app.tab?.rig?.valid&&document.querySelector(".rig-stage")?.dataset.wanted==='+
        'document.querySelector(".rig-stage")?.dataset.serial&&!app.tab.rig.preview.busy',360)
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const change=(sel,val)=>script('((n)=>{n.value='+JSON.stringify(val)+';n.dispatchEvent(new Event("change"))})('+
        'document.querySelector('+JSON.stringify(sel)+'))')
    const edit=async(label,value)=>{await change('[aria-label="'+label+'"]',value);await ready()}
    const press=async label=>{await click('[aria-label="'+label+'"]');await ready()}
    const add=async bone=>{
        await click('.rig-tools [aria-label="添加骨骼控制"]')
        await until('core.$("modal").open')
        await change('#modal [aria-label="类型"]','pin')
        await change('#modal [aria-label="起始骨骼"]',bone)
        await click('#modal [data-answer="yes"]')
        await until('r.data.controls.some(c=>c.bone==="'+bone+'")')
        await ready()
    }
    await resize(1536,978)
    try{
        await evaluate('await api.open("'+path+'")')
        await ready()
        await script('window.r=app.tab.rig;true')
        await change('.rig-clock',.9)
        await ready()
        const metrics=await script('r.pose.body')
        assert(metrics.iterations>=1&&metrics.shift>.03&&metrics.peak>0&&metrics.peak<.0002)
        assert(await script('!document.querySelector(".rig-fit").hidden'))
        assert(await script('r.pose.hints.every(h=>Math.hypot(...r.pose.nodes[h.bone].position.map((x,i)=>x-h.target[i]))<.0002)'))
        await shot('desktop')
        const point=await evaluate('const m=await import("./rig-geometry.js");const c=document.querySelector(".rig-overlay");'+
            'const b=c.getBoundingClientRect(),p=m.projector(r.lens,b.width,b.height).screen(r.pose.hints[1].target);'+
            'return {x:b.x+p.x,y:b.y+p.y}')
        const move=(type,x,y,buttons)=>call('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount:1})
        await move('mousePressed',point.x,point.y,1)
        await move('mouseMoved',point.x-23,point.y-11,1)
        await move('mouseReleased',point.x-23,point.y-11,0)
        await until('r.selected===1&&r.data.controls[1].keys[1].target[0]!==-.1')
        await ready()
        assert.equal(await script('r.data.controls[0].keys[1].target[0]'),.34)
        await script('edit.undo()')
        await until('r.data.controls[1].keys[1].target[0]===-.1')
        await ready()
        await edit('位移上限',0)
        await edit('最大迭代',10)
        await edit('容差',1e-7)
        assert.equal(await script('r.pose.body.shift'),0)
        assert(await script('r.pose.body.iterations<=10'))
        await edit('限制关节','ArmR')
        await press('添加关节限制')
        await edit('最大转角 °',22)
        await edit('关节刚度',.73)
        await edit('自由度','X')
        await edit('下限 ° X',-18)
        await edit('上限 ° X',6)
        assert(await script('r.data.body.limits.some(l=>l.bone==="ArmR"&&String(l.min)==="-18,0,0"&&String(l.max)==="6,0,0")'))
        await script('document.querySelector(\'[aria-label="自由度"]\').scrollIntoView({block:"center"})')
        await until('core.$("toast").hidden')
        await shot('hinge')
        await evaluate('await api.save(true)')
        const hinge=JSON.parse(await readFile(file,'utf8')).body.limits.at(-1)
        assert.deepEqual(hinge.min,[-18,0,0])
        assert.deepEqual(hinge.max,[6,0,0])
        const limits=await evaluate('const m=await import("./rig-data.js");return m.readRig('+JSON.stringify(await readFile(file,'utf8'))+').body.limits')
        assert.deepEqual(limits.at(-1),hinge)
        await edit('上限 ° Z',11)
        assert(await script('document.querySelector(\'[aria-label="自由度"]\').value==="box"'))
        await edit('自由度','locked')
        assert(await script('r.data.body.limits.some(l=>l.bone==="ArmR"&&String(l.max)==="0,0,0")'))
        await edit('自由度','sphere')
        assert(await script('!r.data.body.limits.some(l=>l.bone==="ArmR"&&("min" in l||"max" in l))'))
        assert(await script('r.data.body.limits.some(l=>l.bone==="ArmR"&&l.angle===22&&l.stiffness===.73)'))
        await press('指定弯曲')
        assert(await script('!r.data.controls[1].pole'))
        await evaluate('await api.save(true)')
        const saved=JSON.parse(await readFile(file,'utf8'))
        assert.equal(saved.body.limits.at(-1).angle,22)
        assert.equal(saved.body.tolerance,1e-7)
        await press('删除当前控制')
        assert(await script('!r.data.body.limits.some(l=>l.bone==="ArmR"||l.bone==="ClavicleR")'))
        for(let i=0;i<3;i++)await press('删除当前控制')
        assert(await script('!r.data.body&&!r.pose.body&&!r.data.controls.length'))
        await add('FootL')
        assert(await script('r.data.body.root==="Hips"&&r.data.controls[0].lock'))
        await add('HandR')
        assert.equal(await script('r.data.controls.length'),2)
        await press('指定弯曲')
        assert(await script('r.data.controls[1].pole.length===3'))
        await evaluate('edit.change(app.tab,{changes:{from:0,to:app.tab.cm.doc.length,insert:'+JSON.stringify(original)+'}});'+
            'await api.save(true)')
        await until('r.data.controls.length===4')
        await ready()
        await resize(390,844)
        await until('document.querySelector(".rig-stage").clientWidth>300')
        assert(await script('document.querySelector(".rig-editor").scrollWidth<=390'))
        await until('core.$("toast").hidden')
        await shot('mobile')
        assert.deepEqual(errors,[])
        console.log('Four goals, residuals, cross-selection dragging, limits, pole, undo, save and pin removal OK',metrics)
    }catch(error){
        await shot('failure')
        console.error(await script('JSON.stringify([app.tab?.path,app.logs.slice(-2),document.querySelector(".rig-pending")?.innerText])'))
        throw error
    }
}
