import assert from 'node:assert/strict'
import {plansFor,samePlan,evidence} from '../../tools/setup/installer/ui/device-matrix.js'

/** Each valid draft occurs exactly once, independent of the selected batch dimension. */
export function checkPlans(){
    for(const mode of ['quality','balanced','performance','ultra-performance','dlaa']){
        for(const rays of [true,false]){
            for(const frames of ['off','auto','2x','3x','4x','5x','6x']){
                const base={width:2560,height:1440,target:mode==='dlaa'?0:60,refresh:frames==='auto'?144:0,
                    mode,rays,frames,reflex:'boost',model:rays?'E':'L'}
                for(const [kind,len] of [['pair',4],['single',1],['matrix',20],['modes',5],['frames',7]]){
                    const rows=plansFor(base,kind)
                    assert.equal(rows.length,len)
                    assert.equal(new Set(rows.map(row=>JSON.stringify(row))).size,len)
                    assert.equal(rows.filter(row=>samePlan(row,base)).length,1)
                    for(const row of rows){
                        assert.equal(row.model,rays===row.rays?base.model:'default')
                        assert.equal(row.refresh,row.frames==='auto'?base.refresh:0)
                        assert.equal(row.target,row.mode==='dlaa'?0:base.target)
                        assert.equal(row.reflex,'boost')
                    }
                }
            }
        }
    }
    const one={plan:{},report:{status:'ready',test:true,window:{rendered:3}}}
    const result=evidence('flux','matrix',true,20,[one])
    assert.equal(result.recorderPasses,1)
    assert.equal(result.windowPasses,1)
    assert(result.interrupted)
}

/** Simulate a cancelled in-flight recheck of the exact applied configuration. */
export async function cancelApplied({click,script,until,input}){
    await script(`window.originalFetch=window.fetch
        window.fetch=(url,options)=>{
            if(url==='api/probe')return new Promise(resolve=>{
                window.finishProbe=()=>resolve(Response.json({status:'failed'}))
            })
            return window.originalFetch(url,options)
        }`)
    for(const close of [false,true]){
        await click('device')
        await input('deviceScope','modes')
        await script('window.finishProbe=null')
        await click(close?'deviceCheck':'deviceScan')
        await until('typeof window.finishProbe==="function"')
        await click(close?'deviceClose':'deviceStop')
        await script('window.finishProbe()')
        await until('!el("deviceCheck").disabled || !el("deviceDialog").open')
        if(!close){
            assert(await script('el("deviceApply").disabled&&el("deviceExport").hidden'))
            await click('deviceClose')
        }
        assert.equal(await script('el("device").innerText'),'DLSS · 540p')
    }
    await script('window.fetch=window.originalFetch')
}

/** Capture the downloadable Blob without relying on the browser's default Downloads folder. */
export async function scanChecks({click,script,until,input,shot}){
    await script(`const create=URL.createObjectURL.bind(URL)
        URL.createObjectURL=blob=>{
            if(blob.type==='application/json')window.deviceBlob=blob.text().then(JSON.parse)
            return create(blob)
        }
        HTMLAnchorElement.prototype.click=function(){window.fileName=this.download}`)
    async function save(){
        await script('window.deviceBlob=null')
        await click('deviceExport')
        const report=await script('window.deviceBlob')
        assert.equal(report.format,'tenon.device-check.v1')
        assert.equal(report.game,'meridian')
        assert(!(JSON.stringify(report).includes('测试 模块')))
        assert.equal(await script('window.fileName'),'Tenon-meridian-DLSS-'+report.scope+'.json')
        return report
    }
    for(const [kind,count] of [['pair',4],['modes',5],['frames',7],['matrix',20]]){
        await input('deviceScope',kind)
        assert(await script('el("deviceExport").hidden'))
        await click('deviceScan')
        await until('!el("deviceScan").disabled')
        assert.equal(await script('el("deviceChoices").children.length'),count)
        const report=await save()
        assert.equal(report.scope,kind)
        assert.equal(report.requested,count)
        assert.equal(report.completed,count)
        assert.equal(report.interrupted,false)
        assert.equal(report.passed,1)
        assert.equal(report.recorderPasses,1)
        assert.equal(report.windowPasses,0)
        assert.equal(report.rows.find(row=>row.report.status==='ready').phase,'initialization')
        assert(await script('el("device-model").value==="E"&&!el("deviceApply").disabled'))
        if(kind==='matrix')await shot('matrix')
    }
    await input('deviceScope','pair')
    await input('device-height','1080')
    await click('deviceScan')
    await until('el("deviceProgress").textContent.startsWith("2 / 4")')
    await click('deviceStop')
    await until('!el("deviceScan").disabled')
    const partial=await save()
    assert.equal(partial.completed,1)
    assert.equal(partial.interrupted,true)
    assert.equal(partial.passed,0)
    assert(await script('el("deviceApply").disabled&&el("deviceStop").hidden'))
    await input('device-height','540')
    await input('device-rays','true')
    await input('device-model','E')
    await input('device-frames','auto')
    await input('device-refresh','144')
    await click('deviceScan')
    await until('!el("deviceApply").disabled')
}
