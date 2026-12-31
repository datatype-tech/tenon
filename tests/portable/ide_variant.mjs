import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Switch the glass centerpiece to another loaded material and inspect both states without editing TML. */
export async function testVariant({call,script,evaluate,until,click,project,errors}){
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
        await writeFile(join(folder,'variant-'+label+'.png'),Buffer.from(data,'base64'))
    }
    await writeFile(path,JSON.stringify({version:1,nodes}))
    await call('Emulation.setDeviceMetricsOverride',{width:1480,height:920,deviceScaleFactor:1,mobile:false})
    await evaluate('app.settings.preview=640;await api.refresh();await api.open("assets/Stage.tnm","visual")')
    await until('app.scene?.entries.get("Amber")?.values.material==="Tea"')
    await evaluate('await api.openLogic()')
    await until('app.tab?.logic?.data?.nodes.length===1')
    await click('[data-id="Start"] .out')
    await set('.logic-tools select','variant')
    await click('.logic-tools [title="添加节点"]')
    await until('app.tab.logic?.selected==="Variant1"')
    assert(await script('!!document.querySelector("#logic-surfaces [value=Amber]")'))
    assert(!await script('document.querySelector("#logic-surfaces [value=Bronze]")'))
    assert(await script('!!document.querySelector("#logic-materials [value=Bronze]")'))
    assert(!await script('document.querySelector("#logic-materials [value=Camera]")'))
    await set('#logic-key','Amber')
    await set('#logic-field','Bronze')
    await set('#logic-id','Gild')
    await until('app.tab.logic?.selected==="Gild"')
    await click('[title="自动排列当前图"]')
    await click('.logic-footer [title="模拟一帧"]')
    await until('app.tab.logic.trace?.outputs.get("Amber.material")==="Bronze"')
    assert(await evaluate('return await api.save()'))
    const saved=JSON.parse(await readFile(path,'utf8')).nodes.find(n=>n.id==='Gild')
    assert.deepEqual([saved.op,saved.key,saved.field,saved.value],['variant','Amber','Bronze',1])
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
    await click('[data-id="Gild"] .logic-title')
    await click('[title="运行至节点 · Gild"]')
    await until('app.job?.state==="error"||(app.playing&&app.stats?.paused&&+app.stats.completed>0)',3400)
    assert.notEqual(await script('app.job?.state'),'error',await script('app.job?.log'))
    const sample=await script('app.samples.at(-1).values')
    assert.deepEqual([sample.node,sample.value],['Gild',1])
    await shot('play')
    await click('#stop')
    await until('!app.playing')
    assert.deepEqual(await readFile(stage),original)
    assert.deepEqual(errors,[])
    console.log('Runtime and editor switched Amber to Bronze, changed channel samples',delta)
}
