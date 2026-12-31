import {tr} from './project-language.js'
import {keyNames} from './processor-types.js'
import {compileProcessors} from './processor-dsp.js'
import {audioTracks} from './timeline-format.js'
import {series,at} from './timeline-sample.js'

const hz=48000
const sample=t=>Math.round(t*hz)
const limit=x=>Math.max(-1,Math.min(x,1))

/** Normalize both legacy speech and authored clips. The interval is half open at its right edge. */
export function score(doc){
    const graphs=new Map(doc.inserts??[])
    const curves=new Map((doc.mix||[]).map(([id,rows])=>[id,series({kind:'mix',rows},{slot:1})]))
    const tracks=audioTracks.filter(k=>doc[k]?.length).map(key=>{
        const speech=key==='speech',bus=speech?'dialogue':key
        const cues=doc[key].map((row,i)=>{
            const [start,path]=row
            if(speech)return {start,path,end:doc[key][i+1]?.[0]??doc.duration,trim:0,level:row[3],rise:0,fall:0,loop:false}
            const [,,end,trim,level,rise,fall,loop]=row
            return {start,path,end,trim,level,rise,fall,loop}
        })
        return {bus,cues,curve:curves.get(bus),rows:graphs.get(bus)}
    })
    return {master:curves.get('master'),tracks}
}

export function volume(c,t){
    let value=c.level
    if(c.rise)value*=Math.max(0,Math.min(1,(t-c.start)/c.rise))
    if(c.fall)value*=Math.max(0,Math.min(1,(c.end-t)/c.fall))
    return value
}

function reader({cues,curve},begin,decode){
    let index=0,clip
    return async (left,right,first,end)=>{
        while(index<cues.length){
            const c=cues[index],start=sample(c.start-begin)
            if(start>=end)break
            let stop=sample(c.end-begin)
            const trim=sample(c.trim)
            if(first<stop&&c.level>0){
                clip??=await decode(c.path)
                if(trim>=clip.length)throw Error(tr('源偏移超出音频时长 · ','Source offset exceeds duration · ')+c.path)
                if(!c.loop)stop=Math.min(stop,start+clip.length-trim)
                const a=clip.getChannelData(0),b=clip.numberOfChannels>1?clip.getChannelData(1):a
                for(let i=Math.max(first,start);i<Math.min(stop,end);i++){
                    const frame=(i-start+trim)%clip.length
                    const t=begin+i/hz
                    const gain=volume(c,t)*(curve?at(curve,t):1)
                    left[i-first]+=a[frame]*gain
                    right[i-first]+=b[frame]*gain
                }
            }
            if(stop>end)break
            clip=null
            index++
        }
    }
}

/** Capture dry stereo stems after clip fades and bus automation. Detectors
 * read this snapshot before inserts, including reciprocal sidechains. */
export function stemReader(tracks,begin,decode){
    const stems=tracks.map(t=>({bus:t.bus,pull:reader(t,begin,decode)}))
    return async (first,end)=>{
        const dry=Object.create(null)
        for(const {bus,pull} of stems){
            const pair=[new Float64Array(end-first),new Float64Array(end-first)]
            await pull(...pair,first,end)
            dry[bus]=pair
        }
        return dry
    }
}

/** Generate contiguous blocks, retaining at most one decoded source per audio track. */
export function mixInput(doc,begin,decode){
    const {master,tracks}=score(doc)
    const stems=tracks.some(t=>t.rows&&keyNames(t.rows).length)?stemReader(tracks,begin,decode):null
    const readers=tracks.map(t=>({bus:t.bus,pull:stems?null:reader(t,begin,decode),
        run:t.rows?compileProcessors(t.rows,false,t.bus):null}))
    let first=0
    return async end=>{
        if(!Number.isSafeInteger(end)||end<=first)throw Error(tr('混音窗口必须连续向前','Mix windows must advance in sequence'))
        const count=end-first
        const a=new Float64Array(count),b=new Float64Array(count)
        let left,right
        const keys=stems?await stems(first,end):null
        for(const {bus,pull,run} of readers){
            if(!run){
                if(pull)await pull(a,b,first,end)
                else for(let i=0;i<count;i++){a[i]+=keys[bus][0][i];b[i]+=keys[bus][1][i]}
                continue
            }
            left??=new Float64Array(count)
            right??=new Float64Array(count)
            if(keys)run(...keys[bus],left,right,keys)
            else{
                left.fill(0);right.fill(0)
                await pull(left,right,first,end)
                run(left,right,left,right)
            }
            for(let i=0;i<count;i++){a[i]+=left[i];b[i]+=right[i]}
        }
        if(master)for(let i=0;i<count;i++){
            const gain=at(master,begin+(first+i)/hz)
            a[i]*=gain
            b[i]*=gain
        }
        first=end
        return [a,b]
    }
}

/** Apply the selected graph before clamping or narrowing to output precision. */
export function mixBlocks(doc,begin,decode){
    const process=doc.processors?.length?compileProcessors(doc.processors):null
    const source=mixInput(doc,begin,decode)
    return async end=>{
        const [a,b]=await source(end)
        const left=new Float32Array(a.length),right=new Float32Array(b.length)
        if(process)process(a,b,left,right)
        else for(let i=0;i<a.length;i++){
            left[i]=limit(a[i])
            right[i]=limit(b[i])
        }
        return [left,right]
    }
}

/** Schedule at audio-context time, so an expensive viewport draw does not drift the gain curves. */
export function automate(param,curve,origin,first){
    if(!curve?.length)return
    param.setValueAtTime(at(curve,first),origin+first)
    for(let i=1;i<curve.length;i++){
        const end=curve[i].t
        if(end<=first)continue
        const start=Math.max(first,curve[i-1].t)
        if(curve[i].mode==='step'){
            param.setValueAtTime(curve[i].v,origin+end)
            continue
        }
        const n=curve[i].h?Math.max(2,Math.min(256,Math.ceil((end-start)*200))):1
        for(let j=1;j<=n;j++){
            const t=j===n?end:start+(end-start)*j/n
            param.linearRampToValueAtTime(at(curve,t),origin+t)
        }
    }
}
