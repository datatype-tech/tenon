import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Verify mapping a procedural parent from the inspector and then from a game rule.
 * The test uses actual level pixels and leaves the project's original level intact.
 */
export async function testTexture({call,script,evaluate,until,click,project,errors}){
    const stage=join(project,'assets/Stage.tnm'),path=join(project,'assets/tenon.logic.json')
    const original=await readFile(stage)
    const nodes=[{id:'Start',op:'event',key:'begin'}]
    const set=(selector,value)=>script(`(e=>{e.value=${JSON.stringify(value)};
        e.dispatchEvent(new Event('change'))})(document.querySelector(${JSON.stringify(selector)}))`)
    const shot=async label=>{
        const folder=process.env.TENON_EDITOR_SHOTS
        if(!folder)return
        await evaluate('await new Promise(done=>setTimeout(done,260))')
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(folder,'texture-'+label+'.png'),Buffer.from(data,'base64'))
    }
    await writeFile(path,JSON.stringify({version:1,nodes}))
    await call('Emulation.setDeviceMetricsOverride',{width:1480,height:920,deviceScaleFactor:1,mobile:false})
    await evaluate('app.settings.preview=640;await api.refresh();await api.open("assets/Stage.tnm","visual");api.select("Marble")')
    await until('document.querySelector("#source-albedo_map")?.options.length===2')
    assert(await script('!!document.querySelector("#source-normal_map [value=Flutes]")'))
    assert(!await script('document.querySelector("#source-occlusion_map")'))
    await set('#source-albedo_map','Flutes')
    const selected='app.scene?.entries.get("Marble")?.values.albedo_source'
    await until(selected+'==="Flutes"&&!document.querySelector("#inspector").inert',650)
    assert.equal(await script('app.scene.entries.get("Marble").values.roughness'),.42)
    await shot('sources')
    await script('edit.undo()')
    await until('app.scene&&'+selected+'===undefined&&app.scene.text===core.textOf(app.tab)',650)
    await script('edit.undo(true)')
    await until(selected+'==="Flutes"&&app.scene.text===core.textOf(app.tab)',650)
    assert(await evaluate('return await api.save()'))
    assert.match(await readFile(stage,'utf8'),/albedo_source="Flutes"/)
    await script('edit.undo()')
    await until('app.scene&&'+selected+'===undefined&&app.scene.text===core.textOf(app.tab)',650)
    assert(await evaluate('return await api.save()'))
    assert.deepEqual(await readFile(stage),original)
    await evaluate('await api.openLogic()')
    await until('app.tab?.logic?.data?.nodes.length===1')
    await click('[data-id="Start"] .out')
    await set('.logic-tools select','texture')
    await click('.logic-tools [title="添加节点"]')
    await until('app.tab.logic?.selected==="Texture1"')
    assert.equal(await script('document.querySelector("#logic-slot").options.length'),5)
    await set('#logic-key','Marble')
    await set('#logic-field','Flutes')
    await set('#logic-slot','normal_map')
    await set('#logic-slot','albedo_map')
    await set('#logic-id','Glaze')
    await until('app.tab.logic?.selected==="Glaze"')
    await click('[title="自动排列当前图"]')
    await click('.logic-footer [title="模拟一帧"]')
    await until('app.tab.logic.trace?.outputs.get("Marble.albedo_map")==="Flutes"')
    assert(await evaluate('return await api.save()'))
    const saved=JSON.parse(await readFile(path,'utf8')).nodes.find(n=>n.id==='Glaze')
    assert.deepEqual([saved.op,saved.key,saved.field,saved.slot,saved.value],['texture','Marble','Flutes','albedo_map',1])
    await shot('rules')
    await click('.signal-open')
    await until('document.querySelector(".signal-panel .mat-frame>img")?.dataset.sample==="1"',850)
    const delta=await script(`(()=>{
        const pixels=Array.from(document.querySelectorAll('.signal-panel .mat-frame img'),image=>{
            const c=document.createElement('canvas')
            c.width=image.naturalWidth;c.height=image.naturalHeight
            const g=c.getContext('2d')
            g.drawImage(image,0,0)
            return g.getImageData(0,0,c.width,c.height).data
        })
        return pixels[0].reduce((count,x,i)=>count+Number(Math.abs(x-pixels[1][i])>5),0)
    })()`)
    assert(delta>12000,delta)
    await shot('compare')
    await click('.signal-panel .signal-controls input')
    await until('document.querySelector(".signal-panel .mat-frame>img")?.dataset.sample==="2"')
    assert(await script('document.querySelector(".signal-panel .mat-frame>img").src===document.querySelector(".signal-panel .mat-reference img").src'))
    await click('.signal-panel .modal-header button')
    await click('[data-id="Glaze"] .logic-title')
    await click('[title="运行至节点 · Glaze"]')
    await until('app.job?.state==="error"||(app.playing&&app.stats?.paused&&+app.stats.completed>0)',3400)
    assert.notEqual(await script('app.job?.state'),'error',await script('app.job?.log'))
    const sample=await script('app.samples.at(-1).values')
    assert.deepEqual([sample.node,sample.value],['Glaze',1])
    await shot('play')
    await click('#stop')
    await until('!app.playing')
    assert.deepEqual(await readFile(stage),original)
    assert.deepEqual(errors,[])
    console.log('Inspector, undo, save, rule, live breakpoint. Changed channel samples',delta)
}
