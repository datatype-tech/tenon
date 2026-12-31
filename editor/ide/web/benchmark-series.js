import {planKey,requireValue} from './device-evidence.js'
import {benchmarkEvidence} from './benchmark-evidence.js'
import {maxBenchmarks} from './benchmark-budget.js'

const fatal=['failed','missing','timeout','mismatch']
const phases=['done','invalid','unsupported',...fatal]

/** Preserve one native measurement for the whole series. Never infer results for missing plans. */
export function benchmarkSeries(name,doc){
    const {rows=[],phase,settings,platform}=doc
    const {series,...base}=settings
    requireValue(doc.format==='tenon.benchmark-series.v1'&&['windows','linux'].includes(platform))
    requireValue(settings.device===undefined&&doc.device===undefined)
    requireValue(Array.isArray(series)&&series.length>=2&&series.length<=maxBenchmarks)
    requireValue(Array.isArray(rows)&&rows.length<=series.length)
    const plain={format:'tenon.benchmark.v1',clock:doc.clock,warmup:doc.warmup,stride:doc.stride,
        native:doc.native,settings:base,phase:'done',platform}
    const standard=benchmarkEvidence(plain)
    const used=new Set(),accepted=[],results=[]
    for(const [index,p] of series.entries()){
        requireValue(p.width===undefined||(Number.isSafeInteger(p.width)&&p.width>=0))
        const plan={...p,width:p.width||p.height*16/9}
        const key=planKey({...plan,reflex:plan.reflex??'off'})
        requireValue(plan.width===standard.width&&plan.height===standard.height&&!used.has(key))
        used.add(key)
        const row=rows[index]
        const state=index>=rows.length?'pending':row.phase
        const {mode,model,rays,frames,target,refresh,reflex}=plan
        results.push({mode,model,rays,frames,target,refresh,reflex,phase:state})
        if(index>=rows.length)continue
        requireValue(phases.includes(state)&&(!fatal.includes(state)||index===rows.length-1))
        if(state!=='done'){
            requireValue(row.device===undefined)
            continue
        }
        requireValue(!!row.device)
        const data=benchmarkEvidence({...plain,settings:{...base,device:p},device:row.device})
        accepted.push({name:name+' · '+String(index+1).padStart(2,'0'),data})
    }
    const last=rows.at(-1)?.phase
    if(fatal.includes(last))requireValue(phase===last)
    else if(rows.length<series.length)requireValue(phase==='stopped')
    else requireValue(phase===(accepted.length===series.length?'done':'partial'))
    const batch={name,platform,phase,requested:series.length,completed:rows.length,passed:accepted.length,results}
    if(!accepted.length)accepted.push({name,data:standard})
    return accepted.map(entry=>({...entry,batch}))
}

/** Bound the total work for mixed files by requested profiles, including interrupted ones. */
export function combineFiles(files){
    const result=files.flat()
    const batches=new Set(result.map(row=>row.batch).filter(Boolean))
    let count=result.filter(row=>!row.batch).length
    for(const batch of batches)count+=batch.requested
    requireValue(count<=maxBenchmarks&&result.length>0)
    return result
}
