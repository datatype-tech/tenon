import {checkGame,planKey,requireValue} from './device-evidence.js'

const count=40,limit=180000000
const phases=['done','device','stopped','stopping','timeout','missing','failed','invalid','mismatch','unsupported']
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const close=(n,target)=>Number.isFinite(n)&&Math.abs(n-target)<1e-8
const sum=a=>a.reduce((x,y)=>x+y,0)
const matches=(s,re)=>typeof s==='string'&&re.test(s)

function adapterKey(a){
    requireValue(matches(a.name,/^[^\x00-\x1f]{1,256}$/)&&matches(a.driver,/^\d{1,10}$/))
    requireValue(matches(a.type,/^[0-4]$/))
    for(const v of [a.vendor,a.device])requireValue(matches(v,/^0x[0-9a-fA-F]{4,8}$/))
    return [a.type,a.vendor,a.device,a.driver,a.name].join('/')
}

/** Optional driver clocks report sample counts. Never substitute submission times. */
function feedback(timing,m){
    if(timing===undefined)return
    if(timing.reflex!==undefined)requireValue(['off','on','boost'].includes(timing.reflex))
    for(const key of ['display','inputToGpu','gpu']){
        const value=timing[key]
        if(value===undefined)continue
        requireValue(integer(value.samples,1,count+(key==='display'?m.generated:0)))
        requireValue(Number.isFinite(value.medianMs)&&Number.isFinite(value.p95Ms))
        requireValue(value.medianMs>0&&value.p95Ms>=value.medianMs&&value.p95Ms<=limit/1000)
    }
}

/** Recompute the exported summary from forty queue intervals after the fixed warmup. */
function measure(m,width,plan){
    requireValue(m.frames===count&&typeof m.test==='boolean')
    requireValue(integer(m.minWidth,1,width)&&integer(m.maxWidth,m.minWidth,width))
    if(!plan)requireValue(m.minWidth===width)
    const t=m.intervalsUs,g=m.generatedPerFrame
    requireValue(Array.isArray(t)&&Array.isArray(g)&&t.length===count&&g.length===count)
    const multiplier=plan?.frames||'off'
    const cap=multiplier==='off'?0:multiplier==='auto'?5:parseInt(multiplier)-1
    requireValue(g.every(n=>integer(n,0,cap))&&sum(g)===m.generated)
    requireValue(t.every(n=>integer(n,1,limit))&&sum(t)===m.durationUs&&m.durationUs<=limit)
    const sorted=t.slice().sort((x,y)=>x-y)
    const seconds=m.durationUs/1e6
    requireValue(close(m.fps,count/seconds)&&close(m.submitted,(count+m.generated)/seconds))
    requireValue(close(m.medianMs,(sorted[19]+sorted[20])/2000)&&close(m.p95Ms,sorted[37]/1000))
    feedback(m.timing,m)
    return adapterKey(m.adapter)
}

/** Older library exports omit a 16:9 width and the Reflex choice. Preserve the latter as unspecified. */
function dimensions(s){
    const width=s.width||s.height*16/9
    requireValue(integer(width,32,8192)&&integer(s.height,32,8192))
    if(s.width!==undefined)requireValue(integer(s.width,0,8192))
    return width
}

export function benchmarkEvidence(doc){
    requireValue(doc.format==='tenon.benchmark.v1'&&doc.clock==='vkQueuePresentKHR')
    requireValue(doc.warmup===16&&doc.stride===2&&phases.includes(doc.phase))
    requireValue(doc.platform===undefined||['linux','windows'].includes(doc.platform))
    requireValue(doc.rows===undefined&&doc.settings.series===undefined)
    const s=doc.settings,game=checkGame(s.game),width=dimensions(s)
    requireValue(['zh','en'].includes(s.language))
    const adapter=measure(doc.native,width)
    const plan=s.device?{...s.device,width:dimensions(s.device)}:null
    if(plan){
        requireValue(plan.width===width&&plan.height===s.height)
        planKey({...plan,reflex:plan.reflex??'off'})
        if(plan.reflex===undefined)plan.reflex='—'
    }
    if(doc.device){
        requireValue(doc.phase==='done'&&!!plan)
        requireValue(measure(doc.device,width,plan)===adapter)
    }else if(plan)requireValue(doc.phase!=='done')
    return {...doc,game,width,height:s.height,plan}
}

/** Align the pilot, output resolution and number of engine ticks per real frame. */
export function benchmarkPair(files){
    requireValue(files.length===1||files.length===2)
    const [a,b]=files.map(x=>x.data)
    if(b)requireValue(a.game===b.game&&a.width===b.width&&a.height===b.height&&a.stride===b.stride)
    const runs=files.flatMap(({data})=>[data.native,data.device].filter(Boolean))
    return {peak:Math.max(...runs.flatMap(item=>item.intervalsUs)),test:runs.some(item=>item.test)}
}
