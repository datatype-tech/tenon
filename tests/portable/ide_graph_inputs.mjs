import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Edit graph constants by material or object, using both the menu and the streamed-name dialog. */
export async function testGraphInputs({call,script,evaluate,until,click,project,errors}){
    const stage=join(project,'assets/Stage.tnm'),parent=join(project,'assets/Celadon.material.json')
    const before=await readFile(stage),original=await readFile(parent)
    const path=join(project,'assets/tenon.logic.json')
    const nodes=[
        {id:'Start',op:'event',key:'begin',next:'Warmth'},
        {id:'Warmth',op:'surface',key:'Bezel',field:'node.Glaze.g',value:.95,next:'Accent'},
        {id:'Accent',op:'surface',key:'Bronze',field:'node.Gold.b',value:.85,next:'Frost'},
        {id:'Frost',op:'surface',key:'Bronze',field:'roughness',value:.06,next:'Later'},
        {id:'Later',op:'surface',key:'Bezel',field:'node.Absent',value:.7}
    ]
    const set=value=>script(`(e=>{e.value=${JSON.stringify(value)};
        e.dispatchEvent(new Event('change'))})(document.querySelector("#logic-field"))`)
    const select=async id=>{
        await click('[data-id="'+id+'"] .logic-title')
        await until('app.tab.logic?.selected==='+JSON.stringify(id))
    }
    const shot=async name=>{
        if(!process.env.TENON_EDITOR_SHOTS)return
        await evaluate('await new Promise(done=>setTimeout(done,220))')
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'nodes-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const size=(width,height,mobile=false)=>call('Emulation.setDeviceMetricsOverride',
        {width,height,deviceScaleFactor:1,mobile})
    await writeFile(path,JSON.stringify({version:1,nodes}))
    await size(1540,960)
    await evaluate('app.settings.preview=640;await api.refresh();await api.open("assets/Stage.tnm","visual")')
    await until('app.scene?.entries.has("Bezel")')
    await evaluate('await api.openLogic()')
    await until('app.tab?.logic?.data?.nodes.length===5')
    await select('Warmth')
    const fields=()=>script('Array.from(document.querySelector("#logic-field").options,o=>o.value)')
    assert.deepEqual((await fields()).slice(15),['node.Glaze.r','node.Glaze.g','node.Glaze.b',
        'node.Gold.r','node.Gold.g','node.Gold.b','node.Rough','custom'])
    await set('node.Glaze.r')
    await select('Later')
    assert((await fields()).includes('node.Absent'))
    await set('custom')
    await until('document.querySelector("dialog[open] input")')
    await click('dialog[open] [data-answer=""]')
    assert.equal(await script('document.querySelector("#logic-field").value'),'node.Absent')
    await select('Frost')
    await set('custom')
    await until('document.querySelector("dialog[open] input")')
    await script('document.querySelector("dialog[open] input").value="Rough"')
    await click('dialog[open] [data-answer=yes]')
    await until('document.querySelector("#logic-field")?.value==="node.Rough"')
    await click('[title="自动排列当前图"]')
    assert(await evaluate('return await api.save()'))
    const saved=JSON.parse(await readFile(path,'utf8')).nodes
    assert.equal(saved.find(n=>n.id==='Warmth').field,'node.Glaze.r')
    assert.equal(saved.find(n=>n.id==='Frost').field,'node.Rough')
    await click('.logic-footer [title="模拟一帧"]')
    await until('app.tab.logic.trace?.outputs.size===4')
    assert.deepEqual(await script('Object.fromEntries(app.tab.logic.trace.outputs)'),{
        'Bezel.node.Glaze.r':.95,'Bronze.node.Gold.b':.85,'Bronze.node.Rough':.06,'Bezel.node.Absent':.7
    })
    await shot('graph')
    await click('.signal-open')
    const ready=n=>until('document.querySelector(".signal-panel .mat-frame>img")?.dataset.sample==="'+n+'"',700)
    await ready(1)
    const enabled='.signal-controls input:checked'
    assert.equal(await script('document.querySelectorAll("'+enabled+'").length'),3)
    assert.equal(await script('document.querySelector(".signal-controls input:disabled").name'),'Bezel.node.Absent')
    const difference=()=>script(`(()=>{
        const images=document.querySelectorAll('.signal-panel .mat-frame img')
        const [a,b]=Array.from(images,img=>{
            const c=document.createElement('canvas')
            c.width=img.naturalWidth;c.height=img.naturalHeight
            const ctx=c.getContext('2d')
            ctx.drawImage(img,0,0)
            return ctx.getImageData(0,0,c.width,c.height).data
        })
        return a.length===960*540*4&&b.length===a.length?a.reduce((n,v,i)=>n+Number(v!==b[i]),0):-1
    })()`)
    assert(await difference()>300)
    await shot('compare')
    await size(390,844,true)
    await shot('phone')
    await script('document.querySelectorAll("'+enabled+'").forEach(e=>e.click())')
    await ready(4)
    assert.equal(await difference(),0)
    await click('.signal-panel .modal-header button')
    assert.deepEqual(await readFile(stage),before)
    assert.deepEqual(await readFile(parent),original)
    assert.deepEqual(errors,[])
}
