import assert from 'node:assert/strict'
import {benchmarkSeries,combineFiles} from '../../editor/ide/web/benchmark-series.js'
import {budgetSummary,budgetTable} from '../../editor/ide/web/benchmark-budget.js'
import {plansFor} from '../../tools/setup/installer/ui/device-matrix.js'

/** A shared baseline, verified profiles and a stopped or rejected attempt. */
export function seriesFixture(sample,scope='modes'){
    const data=sample()
    const {device,settings}=data
    const series=plansFor({...settings.device,width:960,reflex:'auto'},scope)
    const rows=series.map(plan=>{
        const copy=structuredClone(device)
        if(plan.frames==='off'){
            copy.generated=0
            copy.generatedPerFrame.fill(0)
            copy.submitted=copy.fps
        }
        if(plan.mode==='dlaa')copy.minWidth=copy.maxWidth=960
        return {phase:'done',device:copy}
    })
    delete data.device
    delete settings.device
    return {...data,format:'tenon.benchmark-series.v1',settings:{...settings,series},rows,platform:'linux'}
}

function validate(sample){
    const read=doc=>benchmarkSeries('run.json',doc)
    const data=seriesFixture(sample,'matrix')
    const results=read(data)
    assert.equal(results.length,20)
    assert.equal(results[0].data.native,results[1].data.native)
    const summary=budgetSummary(budgetTable(results,60))
    assert.deepEqual(summary.groups.map(g=>g.runs.length),[1,20])
    assert.equal(summary.batches[0].passed,20)
    assert.throws(()=>combineFiles([results,results.slice(0,1).map(x=>({...x,batch:undefined}))]))
    for(const breakIt of [
        d=>delete d.platform,d=>delete d.rows[1].device,d=>d.rows[1].device.durationUs++,
        d=>d.rows[0].device.adapter.driver='123456',d=>d.native.intervalsUs[0]++,
        d=>d.rows[2].phase='unsupported',d=>d.rows[0]={phase:'timeout'},d=>d.rows.pop(),
        d=>d.rows.push(d.rows[0]),d=>d.phase='partial',d=>d.settings.series[1].height=720,
        d=>d.settings.series[1]=d.settings.series[0],d=>d.settings.device=d.settings.series[0],
        d=>d.settings.series.pop(),d=>d.settings.series.push(d.settings.series[0])
    ]){
        const doc=structuredClone(data)
        breakIt(doc)
        assert.throws(()=>read(doc))
    }
    const early=seriesFixture(sample)
    early.rows=early.rows.slice(0,2)
    early.phase='stopped'
    assert.equal(read(early).length,2)
    early.rows[1]={phase:'timeout'}
    assert.throws(()=>read(early))
    early.phase='timeout'
    assert.equal(read(early).length,1)
    delete early.rows
    early.phase='stopped'
    const [native]=read(early)
    assert.equal(native.batch.passed,0)
    assert.equal(native.data.device,undefined)
    const linux=seriesFixture(sample),win={...linux,platform:'windows'}
    const combined=combineFiles([read(linux),read(win)])
    assert.equal(budgetTable(combined,90).groups.length,4)
}

/** Import one file, compare two platforms, then preserve the last view on corrupt input. */
export async function inspectSeries({open,script,shot,resize},sample){
    validate(sample)
    const doc=seriesFixture(sample)
    await open([doc],true)
    assert.equal(await script('document.querySelectorAll(".budget-run").length'),6)
    assert.equal(await script('document.querySelectorAll(".budget-batch").length'),1)
    assert(await script('document.querySelector(".evidence-budget").hidden'))
    await shot('series')
    const second=structuredClone(doc)
    second.platform='windows'
    second.rows[2]={phase:'unsupported'}
    second.phase='partial'
    await open([doc,second])
    assert.equal(await script('document.querySelectorAll(".budget-run").length'),11)
    assert.equal(await script('document.querySelectorAll(".budget-heading").length'),4)
    assert(await script('document.querySelector(".budget-batch .warn").textContent.includes("unsupported")'))
    await resize(320,810)
    await shot('series-320')
    second.phase='done'
    await open([second])
    assert(await script('!!document.querySelector(".evidence-status").textContent'))
    assert.equal(await script('document.querySelectorAll(".budget-run").length'),11)
    await resize(1300,1060)
}
