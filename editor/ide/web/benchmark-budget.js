import {requireValue} from './device-evidence.js'

export const frameTargets=[24,30,40,45,48,50,60,72,75,90,100,120,144,165,180,200,240,360,480]
export const maxBenchmarks=20

/** Compare integer microseconds with the exact rational budget. No rounded FPS or generated frames. */
export function frameBudget(run,target){
    requireValue(frameTargets.includes(target))
    let misses=0,longest=0,streak=0,start=-1,extra=0,slowest=0
    const over=run.intervalsUs.map((time,index)=>{
        if(time>run.intervalsUs[slowest])slowest=index
        const diff=time*target-1000000
        if(diff<=0){
            streak=0
            return false
        }
        misses++
        extra+=diff
        if(++streak>longest){
            longest=streak
            start=index-streak+1
        }
        return true
    })
    const average=run.durationUs*target<=run.frames*1000000
    const p95=misses*20<=run.frames
    return {over,misses,longest,start,slowest,excessMs:extra/target/1000,average,p95,fits:average&&p95}
}

/** Group only matching pilots and drivers. A recorder is never a measurement of NVIDIA inference. */
function category(adapter,recorder){
    if(recorder)return 'recorder'
    if(adapter.type==='4')return 'software'
    if(adapter.type==='1'||adapter.type==='2')return 'hardware'
    return 'other'
}

/** A stable key lets a user keep the same A and B selection while changing the target. */
export function budgetTable(files,target){
    requireValue(files.length>=1&&files.length<=maxBenchmarks)
    const base=files[0].data,groups=new Map(),rows=[],batches=new Set()
    for(const [index,{name,data,batch}] of files.entries()){
        requireValue(data.format==='tenon.benchmark.v1'&&base.game===data.game&&base.width===data.width&&
            base.height===data.height&&base.stride===data.stride)
        for(const pass of ['native','device']){
            if(batch&&pass==='native'){
                if(batches.has(batch))continue
                batches.add(batch)
            }
            const run=data[pass]
            if(!run)continue
            const {adapter:a}=run
            const kind=category(a,run.test)
            const language=data.settings.language,platform=data.platform||'unknown'
            const key=JSON.stringify([kind,a.type,a.vendor,a.device,a.driver,a.name,language,platform])
            if(!groups.has(key))groups.set(key,{adapter:a,language,platform,kind,items:[]})
            const plan=pass==='device'?data.plan:null
            const source=pass==='native'&&batch?batch.name:name
            const item={name:source,index,run,plan,kind,pass,phase:data.phase,budget:frameBudget(run,target)}
            groups.get(key).items.push(item)
            rows.push(item)
        }
    }
    for(const group of groups.values()){
        group.items.sort((a,b)=>a.budget.misses-b.budget.misses||a.run.p95Ms-b.run.p95Ms||b.run.fps-a.run.fps)
    }
    return {game:base.game,width:base.width,height:base.height,target,groups:[...groups.values()],batches:[...batches],rows}
}

/** Preserve individual outlier positions and the hardware context in the exported local summary. */
export function budgetSummary(table){
    const groups=table.groups.map(({adapter,kind,language,platform,items})=>{
        const {type,name,vendor,device,driver}=adapter
        const runs=items.map(({name,index,run,plan,pass,phase,budget:b})=>({
            report:index+1,name,pass,phase,
            plan:plan&&{width:plan.width,height:plan.height,mode:plan.mode,model:plan.model,rays:plan.rays,
                frames:plan.frames,refresh:plan.refresh,target:plan.target,reflex:plan.reflex},
            renderFps:run.fps,submissions:run.submitted,p95Ms:run.p95Ms,
            frames:run.frames,generated:run.generated,underBudget:b.fits,averageMeetsTarget:b.average,p95MeetsTarget:b.p95,
            misses:b.misses,longest:b.longest,excessMs:b.excessMs,slowestFrame:b.slowest+1,
            overBudgetFrames:b.over.flatMap((over,i)=>over?[i+1]:[]),
        }))
        return {adapter:{type,name,vendor,device,driver},kind,language,platform,runs}
    })
    return {format:'tenon.frame-budget.v1',clock:'vkQueuePresentKHR',game:table.game,width:table.width,
        height:table.height,targetRenderFps:table.target,groups,batches:table.batches}
}
