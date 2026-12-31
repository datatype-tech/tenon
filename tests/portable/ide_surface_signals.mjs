import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Route a scalar signal to the scene surface, then check the same output in an actual paused game. */
export async function testSurfaceSignals({call,script,evaluate,until,click,project,errors}){
    const stage=join(project,'assets/Stage.tnm')
    const before=await readFile(stage)
    const path=join(project,'assets/tenon.logic.json')
    const nodes=[
        {id:'Frame',op:'event',key:'tick',next:'Input'},
        {id:'Input',op:'read',key:'pressure',field:'aim',next:'Power'},
        {id:'Power',op:'surface',key:'Light',field:'emission.b',source:'pressure'},
        {id:'Wake',op:'event',key:'begin',next:'Finish'},
        {id:'Finish',op:'surface',key:'Bronze',field:'metallic',value:2.4}
    ]
    const set=(selector,value)=>script(`(e=>{e.value=${JSON.stringify(value)};
        e.dispatchEvent(new Event('change'))})(document.querySelector(${JSON.stringify(selector)}))`)
    const selected=id=>until('app.tab.logic?.selected==='+JSON.stringify(id))
    const shot=async name=>{
        if(!process.env.TENON_EDITOR_SHOTS)return
        await evaluate('await new Promise(done=>setTimeout(done,200))')
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        const file=join(process.env.TENON_EDITOR_SHOTS,'signal-'+name+'.png')
        await writeFile(file,Buffer.from(data,'base64'))
    }
    await writeFile(path,JSON.stringify({version:1,nodes}))
    await call('Emulation.setDeviceMetricsOverride',{width:1540,height:960,deviceScaleFactor:1,mobile:false})
    await evaluate('app.settings.preview=640;await api.refresh();await api.open("assets/Stage.tnm","visual")')
    await until('app.scene?.entries.has("Bronze")')
    await evaluate('await api.openLogic()')
    await until('app.tab?.logic?.data?.nodes.length===5')
    await click('[data-id="Power"] .logic-title')
    await selected('Power')
    assert(await script('document.querySelector("#logic-surfaces [value=Bronze]")!==null'))
    assert(await script('document.querySelector("#logic-surfaces [value=Rib2]")!==null'))
    assert(!await script('document.querySelector("#logic-surfaces [value=Camera]")'))
    assert.equal(await script('document.querySelector("#logic-field").options.length'),16)
    assert.equal(await script('document.querySelector("#logic-field").lastElementChild.value'),'custom')
    await set('#logic-field','emission.g')
    await click('[data-id="Power"] .out')
    await set('.logic-tools select','surface')
    await click('.logic-tools [title="添加节点"]')
    await selected('Surface1')
    await set('#logic-key','Rib2')
    await set('#logic-field','roughness')
    await set('#logic-value',.28)
    await set('#logic-id','Polish')
    await selected('Polish')
    await click('[title="自动排列当前图"]')
    await set('.logic-footer select','aim')
    await set('.logic-footer input',.7)
    await click('.logic-footer [title="模拟一帧"]')
    await until('app.tab.logic.trace?.outputs.size===3')
    const state=await script('Object.fromEntries(app.tab.logic.trace.outputs)')
    assert.deepEqual(state,{'Bronze.metallic':1,'Light.emission.g':.7,'Rib2.roughness':.28})
    assert.deepEqual(await readFile(stage),before)
    assert(await evaluate('return await api.save()'))
    const saved=JSON.parse(await readFile(path,'utf8')).nodes.find(n=>n.id==='Polish')
    assert.equal(saved.field,'roughness')
    assert.equal(saved.key,'Rib2')
    await shot('inspector')
    const compare='.signal-panel .mat-frame>img'
    const enabled='.signal-panel .signal-controls input:checked'
    await script('performance.clearResourceTimings()')
    await click('.signal-open')
    await until('document.querySelector(".signal-panel .mat-frame>img")?.dataset.sample==="1"',700)
    const difference=()=>script(`(()=>{
        const imgs=Array.from(document.querySelectorAll('.signal-panel .mat-frame img'))
        const channels=imgs.map(img=>{
            const c=document.createElement('canvas')
            c.width=img.naturalWidth;c.height=img.naturalHeight
            const ctx=c.getContext('2d')
            ctx.drawImage(img,0,0)
            return ctx.getImageData(0,0,c.width,c.height).data
        })
        const [a,b]=channels
        return a.length===960*540*4&&b.length===a.length?a.reduce((n,v,i)=>n+Number(v!==b[i]),0):-1
    })()`)
    assert(await difference()>300)
    const baseline=await script('document.querySelector(".signal-panel .mat-reference img").src.length')
    const calls=()=>script('performance.getEntriesByType("resource").filter(e=>e.name.endsWith("/api/scene")).length')
    const previous=await calls()
    assert.equal(previous,2)
    assert.equal(await script('document.querySelectorAll("'+enabled+'").length'),3)
    await script('(()=>{const e=document.querySelector(".signal-panel .mat-wipe input");e.value=48;e.dispatchEvent(new Event("input"))})()')
    await shot('compare')
    await script('document.querySelectorAll("'+enabled+'").forEach(el=>el.click())')
    await until('document.querySelector("'+compare+'").dataset.sample==="4"',700)
    assert.equal(await difference(),0)
    assert.equal(await script('document.querySelector("'+compare+'").src.length'),baseline)
    assert.equal(await calls(),previous)
    await click('.signal-panel .modal-header button')
    await click('.logic-footer [title="回看执行步骤"]')
    await until('app.tab.logic.review?.row.id==="Polish"')
    await click('.logic-record .signal-open')
    await until('document.querySelector("'+compare+'")?.dataset.sample==="1"',700)
    assert.equal(await script('document.querySelectorAll("'+enabled+'").length'),2)
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
    await shot('compare-mobile')
    assert(await script('document.querySelector(".signal-panel .signal-side").getBoundingClientRect().right<=innerWidth'))
    await call('Emulation.setDeviceMetricsOverride',{width:1540,height:960,deviceScaleFactor:1,mobile:false})
    await click('.signal-panel .modal-header button')
    await click('.logic-footer [title="回看执行步骤"]')
    await click('[data-id="Finish"] .logic-title')
    await click('[title="运行至节点 · Finish"]')
    await until('app.job?.state==="error"||(app.playing&&app.stats?.paused&&+app.stats.completed>0)',3400)
    assert.notEqual(await script('app.job?.state'),'error',await script('app.job?.log'))
    await selected('Finish')
    const sample=await script('app.samples.at(-1).values')
    assert.equal(sample.node,'Finish')
    assert.equal(sample.value,1)
    await click('[title="显示全部节点"]')
    await shot('live')
    await click('#stop')
    await until('!app.playing')
    assert.deepEqual(await readFile(stage),before)
    assert.deepEqual(errors,[])
}
