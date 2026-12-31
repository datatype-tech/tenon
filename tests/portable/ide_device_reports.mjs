import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {inspectBench} from './ide_benchmark_reports.mjs'
import {deviceEvidence,matchEvidence} from '../../editor/ide/web/device-evidence.js'
import {plansFor,evidence} from '../../tools/setup/installer/ui/device-matrix.js'

/** Create deterministic device matrix reports for the editor and offline reader. */
export function record(reject){
    const plan={mode:'quality',model:'default',rays:false,frames:'2x',width:960,height:540,target:0,refresh:0,reflex:'auto'}
    const rows=plansFor(plan,'matrix').map(p=>{
        const info={test:true,adapter:'Interface recorder',driver:'104865800'}
        const good={...info,status:'ready',limit:'6',input:p.mode==='dlaa'?'960x540':'480x270',
            window:{rendered:3,generated:p.frames==='off'?0:2,resets:1}}
        const bad={...info,status:'unsupported',reason:'0x00000001'}
        return {plan:p,report:reject&&p.mode==='ultra-performance'?bad:good}
    })
    return evidence('flux','matrix',true,20,rows)
}

/** Validate exported reports without a live adapter and reject incorrect counts and phase labels. */
function examples(){
    const a=deviceEvidence(record(true)),b=deviceEvidence(record(false))
    assert.equal(matchEvidence(a,b).filter(r=>r.changed).length,4)
    for(const corrupt of [
        d=>d.rows.push(d.rows[0]),d=>d.rows[3]=d.rows[0],d=>d.rows[0].recorder=false,
        d=>d.rows[1].report.window.generated=10,d=>d.rows[2].report.window.resets=0,
        d=>d.rows[0].report.input='3840x2160',d=>d.rows[0].report.driver='unknown',d=>d.passed=19,
        d=>d.completed=17,d=>d.interrupted=true,d=>d.rows[2].plan.model='J',d=>d.windowed=false,
        d=>d.rows[0].report.window=undefined,d=>d.rows[0].phase='initialization',d=>d.rows[0].report.test=null
    ]){
        const data=record(false)
        corrupt(data)
        assert.throws(()=>deviceEvidence(data))
    }
    const other=record(false)
    other.rows[0].plan.width=1280
    const diff=matchEvidence(a,deviceEvidence(other))
    assert.equal(diff.filter(r=>!r.comparable).length,2)
    assert.throws(()=>matchEvidence(a,{...b,game:'relay'}))
    const paused=record(false)
    paused.rows=paused.rows.slice(0,1)
    paused.completed=paused.passed=paused.windowPasses=paused.recorderPasses=1
    paused.interrupted=true
    assert.equal(matchEvidence(a,deviceEvidence(paused)).filter(r=>!r.comparable).length,19)
    paused.rows[0].report.test=paused.rows[0].recorder=false
    paused.recorderPasses=0
    assert.equal(matchEvidence(a,deviceEvidence(paused)).filter(r=>r.comparable).length,0)
}

/** Open the local viewer using both the file picker and drop path. Never write to this project. */
export async function testReports({click,script,until,call,errors}){
    examples()
    const images=process.env.TENON_EDITOR_SHOTS
    const pairs=process.env.TENON_TEST_REPORTS?.split('|')
    const records=pairs?await Promise.all(pairs.map(async path=>JSON.parse(await readFile(path,'utf8')))):[record(true),record(false)]
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const count=()=>script('document.querySelectorAll(".evidence-item:not([hidden])").length')
    const shot=async name=>{
        await until('document.querySelector(".evidence-area").scrollWidth<=document.querySelector(".evidence-area").clientWidth+1')
        if(!images)return
        await new Promise(resolve=>setTimeout(resolve,240))
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(images,'device-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const open=async (list,drop=false)=>{
        await script(`(()=>{
            const dt=new DataTransfer()
            const sources=${JSON.stringify(list)}
            for(const [i,doc] of sources.entries()){
                const prefix=doc.settings?.game==='relay'?'Relay':'Flux'
                const name=prefix+'-'+String.fromCharCode(65+i)+'.json'
                dt.items.add(new File([typeof doc==='string'?doc:JSON.stringify(doc)],name,{type:'application/json'}))
            }
            const el=document.querySelector('.evidence-file')
            if(${drop})el.dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true,cancelable:true}))
            else{el.files=dt.files;el.dispatchEvent(new Event("change"))}
        })()`)
        await until('!document.querySelector(".evidence-open").disabled')
    }
    await resize(1420,975)
    await click('#project')
    await click('#popup [title="游戏库设备报告"]')
    await until('!!document.querySelector(".evidence-file")')
    await open([records[0]])
    assert.equal(await count(),20)
    assert(await script('document.querySelector(".evidence-swap").hidden'))
    await open(records,true)
    assert.equal(await count(),20)
    await click('.evidence-filter:nth-child(2)')
    assert.equal(await count(),4)
    await click('.evidence-item:not([hidden]) summary')
    await shot('changes')
    await click('.evidence-swap')
    await until('document.querySelector(".evidence-card").textContent.includes("Flux-B.json")')
    for(const files of [['{bad'],[...records,records[0]],[records[0],{...records[1],game:'relay'}],
        [' '.repeat(262145)],['{"format":"tenon.device-check.v1","format":"tenon.device-check.v1"}']]){
        await open(files)
        assert(await script('!!document.querySelector(".evidence-status").textContent'))
        assert.equal(await count(),20)
        assert(await script('document.querySelector(".evidence-card").textContent.includes("Flux-B.json")'))
    }
    await open(records)
    await click('.evidence-item summary')
    await shot('compare')
    await resize(360,735)
    await shot('narrow')
    await inspectBench({open,script,click,shot,resize})
    await resize(1420,975)
    await click('#modal .modal-header button')
    await until('!document.querySelector("#modal[open]")')
    assert.deepEqual(errors,[])
}
