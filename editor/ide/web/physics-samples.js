import {tr,api,span,el,icon,textOf} from './core.js'
import {current} from './physics-data.js'
import {panel} from './dialogs.js'
import {axes} from './rig-input.js'

/** Interpolate only the display pose. Flipping the second quaternion keeps the arc short.
 * A recorded break occurs at its own solver tick even when that tick was not sampled.
 * @param {object[]} frames Sorted solver snapshots in ticks of 1/120 s.
 * @param {number} tick Fractional preview tick.
 * @returns {object} Interpolated display values or an immutable original snapshot.
 */
export function interpolate(frames,tick){
    let lo=0,hi=frames.length-1
    while(lo<hi){
        const i=(lo+hi)>>1
        if(frames[i].tick<tick)lo=i+1
        else hi=i
    }
    const b=frames[lo]
    if(!lo||tick>=b.tick)return b
    const a=frames[lo-1],s=(tick-a.tick)/(b.tick-a.tick)
    const bodies=new Float64Array(a.bodies.length),joints=new Float64Array(a.joints.length)
    for(let i=0;i<bodies.length;i+=7){
        let dot=0,length=0
        for(let k=i;k<i+3;k++)bodies[k]=a.bodies[k]*(1-s)+b.bodies[k]*s
        for(let k=i+3;k<i+7;k++)dot+=a.bodies[k]*b.bodies[k]
        for(let k=i+3;k<i+7;k++){
            bodies[k]=a.bodies[k]*(1-s)+b.bodies[k]*(dot<0?-s:s)
            length+=bodies[k]**2
        }
        const scale=1/Math.sqrt(length||1)
        for(let k=i+3;k<i+7;k++)bodies[k]*=scale
    }
    for(let i=0;i<joints.length;i+=4){
        const broken=b.joints[i+3]
        joints[i+3]=broken<=tick?broken:-1
        for(let k=i;k<i+3;k++)joints[k]=broken>=0?(broken<=tick?b:a).joints[k]:
            a.joints[k]*(1-s)+b.joints[k]*s
    }
    return {tick,bodies,joints}
}

/** Use a new trial for each throw. No impulse is persisted in a project or undo stack. */
export async function throwBody(v){
    v.pause()
    const b=current(v)
    if(v.group!=='bodies'||!b||(b.mode??'dynamic')!=='dynamic')throw Error(tr('请选择动态刚体','Select a dynamic body'))
    const box=el('div','ph-throw')
    const vec=v.push?.body===b.id?v.push.impulse:[4,2,0]
    axes(box,tr('初始冲量（牛·秒）','Initial impulse (N·s)'),vec,()=>{})
    const fields=[...box.querySelectorAll('input')]
    for(const n of fields){n.min=-1e4;n.max=1e4;n.required=true}
    box.append(span(tr('仅用于本次模拟，沿世界坐标轴作用于质心。','Applied at the center of mass in world axes for this simulation only.'),'muted small'))
    const answer=await panel(tr('冲量试验 · ','Impulse test · ')+b.id,box,[['',tr('取消','Cancel')],['go',tr('施加冲量','Apply impulse'),'primary','Zap']])
    if(!answer||!v.current())return
    if(b!==current(v))throw Error(tr('刚体已更改，请重试','Body changed. Try again.'))
    if(!fields.every(n=>n.validity.valid))throw Error(tr('冲量的每个分量应在 ±10000 以内','Each impulse component must be within ±10,000'))
    return v.preview({body:b.id,impulse:fields.map(n=>n.valueAsNumber)},true)
}

/** Discard stale requests even on an offline worker without fetch cancellation. */
export function sampler(v,stage){
    const info=el('div','floating ph-state row')
    stage.append(info)
    let job
    function cancel(){
        job?.abort()
        job=null
        v.frame=v.samples=null
        v.time=0
        v.push=null
        stage.dataset.ready='false'
    }
    async function preview(push=null,play=false){
        if(!v.current()||!v.data||textOf(v.tab)!==v.source)return
        v.pause()
        cancel()
        v.push=push
        v.refresh()
        const request=job=new AbortController()
        info.hidden=false
        info.classList.remove('error')
        info.replaceChildren(icon('LoaderCircle',14),span(tr('正在模拟','Simulating')))
        try{
            const end=Math.round((v.data.duration??4)*120)
            const opt={text:v.source,frames:Math.min(181,end+1),backend:v.backend,...push}
            const result=await api('physics',opt,request.signal)
            if(job!==request||!v.current()||textOf(v.tab)!==v.source)return
            const rows=result.frames
            if(result.version!==1||result.backend!==(v.backend==='shared'?1:2)||rows?.length!==opt.frames||
                rows[0].tick!==0||rows.at(-1).tick!==end||rows.some((r,i)=>i&&r.tick<=rows[i-1].tick||
                r.bodies.length!==v.data.bodies.length*7||r.joints.length!==v.data.joints.length*4))
                throw Error(tr('求解器返回的物理数据无效','Invalid physics data from solver'))
            info.hidden=true
            v.samples=result
            stage.dataset.ready='true'
            v.refresh()
            if(play)v.play()
        }catch(error){
            if(job!==request||!v.current())return
            info.classList.add('error')
            info.replaceChildren(icon('CircleAlert',14),span(error.message))
        }
    }
    return {preview,cancel}
}
