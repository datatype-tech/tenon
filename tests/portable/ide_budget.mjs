import assert from 'node:assert/strict'
import {inspectSeries} from './ide_series.mjs'
import {budgetSummary,budgetTable,frameBudget} from '../../editor/ide/web/benchmark-budget.js'
import {benchmarkEvidence} from '../../editor/ide/web/benchmark-evidence.js'

/** Check exact thresholds, tied runs, stutters and ignored frame generation. */
function math(sample){
    const run=sample().device
    const assess=(times,target=60)=>frameBudget({...run,intervalsUs:times,durationUs:times.reduce((x,y)=>x+y)},target)
    const all=value=>Array(40).fill(value)
    assert.equal(assess(all(16666)).fits,true)
    assert.equal(assess(all(16667)).misses,40)
    assert.equal(assess(all(10000),100).misses,0)
    const exact=assess([18000,18000,...Array(38).fill(9000)])
    assert(exact.p95&&exact.average&&exact.fits)
    const burst=assess([20000,20000,9000,22000,23000,...Array(35).fill(10000)])
    assert.deepEqual([burst.misses,burst.start,burst.longest,burst.slowest],[4,0,2,4])
    assert.equal(burst.p95,false)
    assert.equal(burst.fits,false)
    assert.equal(assess(all(20000),100).excessMs,400)
    assert.equal(frameBudget(run,100).fits,false)
    assert(frameBudget(run,100).p95)
    assert.throws(()=>frameBudget(run,-1))
    const file=(name,doc)=>({name,data:benchmarkEvidence(doc)})
    const a=file('A',sample()),b=file('B',sample())
    const table=budgetTable([a,b],60)
    assert.equal(table.groups.length,2)
    assert.deepEqual(table.groups.map(g=>g.kind),['software','recorder'])
    const summary=budgetSummary(table)
    assert.equal(summary.targetRenderFps,60)
    assert.deepEqual(summary.groups[1].runs[0].overBudgetFrames,[40])
    assert.equal(summary.groups[1].runs[0].generated,40)
    b.data.settings.language='en'
    assert.equal(budgetTable([a,b],90).groups.length,4)
    b.data.settings.language='zh'
    b.data.native.adapter.driver='new'
    assert.equal(budgetTable([a,b],90).groups.length,4)
    b.data.height=1080
    assert.throws(()=>budgetTable([a,b],60))
    assert.throws(()=>budgetTable(Array(21).fill(a),60))
    assert.throws(()=>budgetTable([],60))
}

/** Inspect synchronized selections and preserve the board when a later file is invalid. */
export async function inspectBudget({open,script,click,shot,resize},sample,docs){
    math(sample)
    await resize(1300,1060)
    await open(docs)
    await click('.evidence-budget')
    assert.equal(await script('document.querySelectorAll(".budget-run").length'),4)
    assert.equal(await script('document.querySelectorAll(".budget-trace i").length'),160)
    await shot('frame-budget')
    await click('.evidence-budget')
    assert.equal(await script('document.querySelector(".budget-sheet")===null'),true)
    const native={...sample(),phase:'stopped',device:undefined}
    await open([sample(),sample(),native],true)
    assert.equal(await script('document.querySelectorAll(".budget-run").length'),5)
    assert.equal(await script('document.querySelectorAll(".budget-trace .late").length'),5)
    assert.equal(await script('document.querySelectorAll(".budget-heading").length'),2)
    await script('((s)=>{s.value=100;s.dispatchEvent(new Event("change"))})(document.querySelector(".budget-target"))')
    assert.equal(await script('document.querySelectorAll(".budget-run[data-fit=false]").length'),5)
    assert.equal(await script('document.querySelectorAll(".evidence-bars .over").length'),4)
    await click('.budget-run:nth-of-type(4) .budget-pin:first-child')
    assert(await script('document.querySelector(".evidence-run strong").textContent.endsWith("-C.json")'))
    await click('.budget-jump')
    assert.equal(await script('document.querySelector(".evidence-cursor").value'),"40")
    await shot('frame-focus')
    await resize(360,752)
    await script('document.querySelector(".evidence-area").scrollTop=0')
    await shot('frame-mobile')
    await open(Array(20).fill(native))
    assert.equal(await script('document.querySelectorAll(".budget-run").length'),20)
    for(const bad of [Array(21).fill(native),[native,native,{...native,format:"bad"}]]){
        await open(bad)
        assert(await script('!!document.querySelector(".evidence-status").textContent'))
        assert.equal(await script('document.querySelectorAll(".budget-run").length'),20)
    }
    await resize(1300,1060)
    await inspectSeries({open,script,shot,resize},sample)
}
