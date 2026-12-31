import {compareFrames} from './frame-score.js'
import {measurements} from './native-picture.js'
import {samples} from './native-sequence.js'
import {zipSync} from './vendor.js'

/** Exclude only the requested warm-up frames from the named render stages. */
export function timings(times,skip){
    const kept=times.slice(skip)
    if(!Number.isInteger(skip)||skip<0||!kept.length||times.some(t=>!Number.isFinite(t)||t<0))
        throw Error('Invalid frame timing data')
    const sorted=[...kept].sort((a,b)=>a-b)
    return {times,skip,count:kept.length,mean:kept.reduce((x,y)=>x+y,0)/kept.length,
        p95:sorted[Math.ceil(kept.length*.95)-1]}
}

/** Stages are CPU-side durations in the engine trace. Keep raw per-stage values for inspection. */
function stages(result,frames){
    const grouped=new Map()
    for(const {cat,ph,name,dur,args} of result.trace.traceEvents){
        if(cat!=='tenon'||ph!=='X')continue
        const i=args.frame
        if(!Number.isInteger(i)||i<0||i>=frames||!Number.isSafeInteger(dur)||dur<0||
            !/^[a-z]+$/.test(name))throw Error('Invalid stage data')
        if(!grouped.has(name))grouped.set(name,Array(frames).fill(null))
        const values=grouped.get(name)
        if(values[i]!==null)throw Error('Duplicate render stage')
        values[i]=dur/1000
    }
    if(!grouped.has('trace')||grouped.get('trace').includes(null))throw Error('Missing trace duration')
    return Object.fromEntries(grouped)
}

function verify(row,frameCount,skip){
    const {result:r,request:q}=row
    if(r.status!=='complete'||!r.image||r.inputs?.length!==frameCount||
        r.width!==q.width||r.height!==q.width*9/16||!r.snapshot?.id)
        throw Error('Incomplete render')
    if(q.backend==='dlss'){
        if(!r.session||r.session.mode!==row.mode||r.session.evaluated!==frameCount||r.session.generated)
            throw Error('Unverified NGX evaluation')
    }else if(r.backend!==q.backend)throw Error('Unexpected backend')
    row.durations=stages(r,frameCount)
    row.timing=timings(measurements(r).times,skip)
}

function final(row){
    const {width,height,backend}=row.result
    return {width,height,backend,samples:samples(row.result)}
}

/** Sequential requests keep a single renderer active. Stop before mixing asset revisions. */
export async function measure(plan,skip,job,render,progress){
    const rows=[]
    let base
    for(const [index,item] of plan.entries()){
        if(job.stop)break
        job.token=crypto.randomUUID()
        const request={...item.request,action:'render',token:job.token,window:false,series:base?.result.snapshot.id??'new'}
        const row={...item,request,status:'rendering'}
        rows.push(row)
        progress(rows,index)
        try{
            const result=await render(request)
            if(job.stop)break
            row.capabilities=result.capabilities
            if(result.status==='changed'||(base&&result.snapshot&&result.snapshot.id!==request.series)){
                row.status='changed'
                break
            }
            if(result.status==='unavailable'){
                row.status='unavailable'
                row.log=result.log
            }else{
                row.result=result
                verify(row,request.frames,skip)
                if(base){
                    const report=await compareFrames(final(row),final(base),0,job.abort.signal,()=>{})
                    if(report.summary?.pairs!==1)throw Error('Final frames do not align')
                    row.difference=report.summary
                }
                row.log=result.log
                row.status='complete'
            }
        }catch(error){
            if(job.stop)break
            row.status='failed'
            row.log=error.message
            delete row.result
            delete row.timing
        }
        if(!index){
            if(row.status!=='complete')break
            base=row
        }
    }
    if(job.stop&&rows.at(-1)?.status==='rendering')rows.pop()
    return rows
}

async function digest(bytes){
    const hash=await crypto.subtle.digest('SHA-256',bytes)
    return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
}

/** Export last images and the raw stage timings, without logs, scene sources or filesystem paths. */
export async function reportZip(rows,candidates=[]){
    const files={},tests=[],first=rows[0]
    for(const row of rows){
        const {id,status,result:r,request:q}=row
        const entry={id,status,backend:q.backend,device:q.device,mode:row.mode||null,capabilities:row.capabilities}
        tests.push(entry)
        if(status!=='complete')continue
        const file=id+'.png',text=atob(r.image)
        const bytes=new Uint8Array(text.length)
        for(let i=0;i<text.length;i++)bytes[i]=text.charCodeAt(i)
        files[file]=bytes
        Object.assign(entry,{file,sha256:await digest(bytes),inputs:r.inputs,reused:r.pipelinesReused,
            session:r.session,stageMs:row.timing,perStageMs:row.durations,delta:row.difference??null,actual:r.backend,
            graphicsSha256:await digest(new TextEncoder().encode(q.graphics))})
    }
    const q=first.request
    const doc={schema:'tenon.render-comparison/1',reference:first.id,width:q.width,height:q.width*9/16,
        frames:q.frames,quality:q.quality,orbit:q.orbit,display:'offscreen',frameGeneration:false,
        deviceCandidates:candidates.map(({id,software,vendor,name})=>({id,software,vendor,name})),
        draftSha256:first.result?.snapshot.draft,revision:first.result?.snapshot.id,
        measurement:'sum of recorded render stages, milliseconds',image:'last rendered frame',
        differences:{mae:'RGB byte units',ssim:'luma BT.709, uniform 8x8, partial edges',worstBlock:'8x8 RGB MAE'},tests}
    files['report.json']=new TextEncoder().encode(JSON.stringify(doc,null,2))
    return zipSync(files,{level:0})
}
