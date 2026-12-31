import assert from 'node:assert/strict'
import {inspectBudget} from './ide_budget.mjs'
import {readFile} from 'node:fs/promises'
import {benchmarkEvidence,benchmarkPair} from '../../editor/ide/web/benchmark-evidence.js'

/** Synthetic queue submissions have no driver clock. The last interval is deliberately long. */
export function sample(){
    const adapter={name:'Test GPU',driver:'23',type:'4',vendor:'0x10005',device:'0x0000'}
    const native={frames:40,generated:0,durationUs:410000,fps:40/.41,submitted:40/.41,medianMs:10,p95Ms:10,
        adapter,minWidth:960,maxWidth:960,test:false,
        intervalsUs:[...Array(39).fill(10000),20000],generatedPerFrame:Array(40).fill(0)}
    const device={...native,test:true,generated:40,minWidth:480,maxWidth:480,submitted:80/.41,
        generatedPerFrame:Array(40).fill(1),timing:{reflex:'on',gpu:{medianMs:8,p95Ms:9,samples:40}}}
    const plan={mode:'quality',model:'default',rays:false,frames:'2x',height:540,target:0,refresh:0}
    return {format:'tenon.benchmark.v1',clock:'vkQueuePresentKHR',phase:'done',warmup:16,stride:2,
        settings:{game:'relay',language:'zh',height:540,device:plan},native,device}
}

function validate(){
    const data=benchmarkEvidence(sample())
    assert.deepEqual(benchmarkPair([{data}]),{test:true,peak:20000})
    assert.equal(data.plan.width,960)
    assert.equal(data.plan.reflex,'—')
    for(const corrupt of [
        d=>d.native.generated++,d=>d.native.durationUs++,d=>d.native.fps=d.native.submitted*2,
        d=>d.native.intervalsUs[1]=0,d=>d.native.medianMs++,d=>d.native.p95Ms++,d=>d.stride++,
        d=>d.device.generatedPerFrame[0]=2,d=>d.device.submitted=d.device.fps,d=>d.settings.device.height++,
        d=>d.device.adapter={...d.native.adapter,driver:'42'},d=>d.device.timing.gpu.samples=45,d=>delete d.device
    ]){
        const doc=sample()
        corrupt(doc)
        assert.throws(()=>benchmarkEvidence(doc))
    }
    const paused={...sample(),phase:'stopped',device:undefined}
    assert.equal(benchmarkEvidence(paused).device,undefined)
    assert.throws(()=>benchmarkPair([{data},{data:{...data,height:600}}]))
}

/** A single slider drives every graph, including the generated frame count for each interval. */
export async function inspectBench({open,script,click,shot,resize}){
    validate()
    const paths=process.env.TENON_TEST_TIMINGS?.split('|')
    const docs=paths?await Promise.all(paths.map(async file=>JSON.parse(await readFile(file,'utf8')))):[sample(),sample()]
    await resize(1400,1110)
    await open(docs)
    assert.equal(await script('document.querySelectorAll(".evidence-pass").length'),4)
    assert.equal(await script('document.querySelectorAll(".evidence-bars span").length'),160)
    assert.equal(await script('document.querySelectorAll(".evidence-delta").length'),0)
    await click('.evidence-worst')
    const times=docs[0].native.intervalsUs
    const index=times.indexOf(Math.max(...times))
    assert.equal(await script('document.querySelector(".evidence-cursor").valueAsNumber'),index+1)
    await script(`(el=>{el.value=12;el.dispatchEvent(new Event("input"))})(document.querySelector(".evidence-cursor"))`)
    assert(await script('Array.from(document.querySelectorAll(".evidence-sample")).every(e=>e.textContent.startsWith("#12 "))'))
    assert.equal(await script('document.querySelectorAll(".evidence-bars i.current").length'),4)
    await shot('benchmark')
    await resize(360,752)
    await shot('benchmark-small')
    await inspectBudget({open,script,click,shot,resize},sample,docs)
    await open([{...sample(),phase:'stopped',device:undefined}])
    assert.equal(await script('document.querySelectorAll(".evidence-pass").length'),1)
    assert(await script('document.querySelector(".evidence-run").textContent.includes("stopped")'))
}
