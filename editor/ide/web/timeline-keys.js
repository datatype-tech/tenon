import {tr} from './project-language.js'
import {seedProperty} from './timeline-properties.js'
import {beds,lanes,sections,instant,spanOf,times,first,startOf,round,grades,validate,encode} from './timeline-format.js'

/** The row arrays are Tenon Film's wire format. Keep the old document intact
 * until the entire transaction, including any changed neighbours, is valid. */
export const picked=(list,selection)=>list.find(t=>t.id===selection?.id)
export const key=(lane,index)=>({id:lane.id,index})
function check(ok,note){if(!ok)throw Error(note)}
const fit=(n,max)=>Math.max(0,Math.min(n,max))
export function insert(g,lane,row,index=-1){
    const {rows,kind}=lane
    if(kind==='clips')return spliceClip(g,lane,index,row)
    if(index>=0)rows.splice(index,1)
    if(!g[kind])g[kind]=rows
    rows.splice(index<0?rows.length:index,0,row)
    const col=first(kind)
    rows.sort((a,b)=>a[col]-b[col])
    return key(lane,rows.indexOf(row))
}
function spliceClip(g,lane,index,row){
    const {rows}=lane
    if(index<0&&!rows.length){
        row[1]=g.duration;g.clips=[row]
        return key(lane,0)
    }
    if(index<0)throw Error(tr('请先选择要拆分的动作','Select an animation to split first'))
    const delta=round(row[1]-rows[index][1])
    if(delta){
        const next=rows[index+1]||rows[index-1]
        check(next&&next[1]>delta,tr('相邻动作时长不足','Adjacent clips are too short'))
        next[1]=round(next[1]-delta)
        next[3]=Math.min(next[1],next[3])
    }
    rows[index]=row
    return key(lane,index)
}
export function splitClip(lane,time,name){
    const i=lane.rows.findIndex((r,i)=>time<startOf(lane,i)+r[1]-1e-7)
    const current=lane.rows[i]
    check(current,tr('请把播放头放在片段内','Place the playhead inside a clip'))
    const start=startOf(lane,i),length=round(time-start)
    check(length>0&&length<current[1],tr('请把播放头放在片段内','Place the playhead inside a clip'))
    const next=[name||current[0],round(current[1]-length),current[2],0,current[4]]
    current[1]=length;current[3]=Math.min(current[3],length)
    lane.rows.splice(i+1,0,next)
    return key(lane,i+1)
}
export function dropped(row,kind,t){
    const next=structuredClone(row)
    for(const n of times(kind))next[n]=round(t+row[n]-row[first(kind)])
    return next
}
export function moveKey(g,lane,i,t){
    const {rows,kind}=lane
    if(kind==='clips'){
        check(i>0,tr('第一个动作从 0 秒开始','The first animation starts at zero'))
        const boundary=startOf(lane,i)
        const step=round(t-boundary)
        check(rows[i-1][1]+step>0&&rows[i][1]-step>0,tr('不能越过相邻动作','Cannot cross an adjacent animation'))
        rows[i-1][1]=round(rows[i-1][1]+step)
        rows[i][1]=round(rows[i][1]-step)
        for(const r of [rows[i],rows[i-1]])r[3]=Math.min(r[3],r[1])
        return key(lane,i)
    }
    return insert(g,lane,dropped(rows[i],kind,t),i)
}
export function remove(g,lane,index,whole=false){
    const {kind,rows}=lane
    if(whole||rows.length===1){
        if(sections.has(kind))g[kind].splice(lane.i,1)
        else delete g[kind]
        if(!g[kind]?.length)delete g[kind]
        return null
    }
    if(kind==='clips'){
        const neighbour=rows[index-1]||rows[index+1]
        neighbour[1]=round(neighbour[1]+rows[index][1])
    }
    rows.splice(index,1)
    if(index===0&&sections.has(kind))rows[0][0]=0
    return key(lane,Math.min(rows.length-1,index))
}
export function scale(g,duration){
    check(duration>0&&duration<=86400,tr('请输入 0 至 86400 秒之间的时长','Enter a duration from 0 to 86,400 seconds'))
    const ratio=duration/g.duration
    for(const {kind,rows} of lanes(g))for(const row of rows){
        const keys=kind==='clips'?[1,3]:[...times(kind)]
        if(kind==='shake')keys.push(5)
        if(beds.includes(kind))keys.push(5,6)
        if(kind==='tracking')keys.push(3)
        for(const i of keys)row[i]=round(row[i]*ratio)
    }
    if(g.clips?.length){
        const last=g.clips.at(-1)
        last[1]=round(last[1]+duration-g.clips.reduce((sum,r)=>sum+r[1],0))
        last[3]=Math.min(last[1],last[3])
    }
    if(g.fade)g.fade=Math.min(duration/2,round(g.fade*ratio))
    g.duration=duration
}
const vector=(v,fallback)=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)?[...v]:[...fallback]
export function cameraKey(camera,time=0,cut=false){
    const c=camera||{}
    return [time,vector(c.pos||c.eye,[2,1.8,6]),vector(c.target,[0,1,0]),c.fov||42,c.focus??6,c.aperture??0,cut,c.roll||0]
}
export function seed(kind,ctx,t,g,channel=null){
    const props=ctx.values||{},unit=[1,1,1],zero=[0,0,0]
    const end=round(Math.min(g.duration,t+Math.min(1.5,g.duration/3)))
    const enter=round((end-t)/6)
    switch(kind){
        case 'camera':return cameraKey(ctx.lens,t,t===0)
        case 'captions':return [t,end,'Caption',tr('字幕','Captions')]
        case 'markers':return [t,'event']
        case 'music':case 'effects':case 'ambience':
            return [t,ctx.sound||'audio.wav',Math.min(end,g[kind]?.find(r=>r[0]>t)?.[0]??end),0,1,0,0,false]
        case 'mix':return [t,1,'linear']
        case 'speech':return [t,ctx.sound||'voice.wav',0,1]
        case 'tracking':return [ctx.node,t,end,enter,zero,.75,'both']
        case 'face':return [ctx.shape||'Smile',t,round((t+end)/2),end,.7]
        case 'clips':return [ctx.clip||'Idle',g.duration,1,0,true]
        case 'shake':return [t,end,4.2,.012,.18,enter]
        case 'objects':return [t,vector(props.pos,zero),vector(props.rot,zero),vector(props.size,unit),props.visible!==false,false]
        case 'look':return [t,grades[channel][3],'smooth']
        case 'variants':return [t,'']
        case 'properties':return [t,seedProperty(props,channel),'smooth']
    }
}
export function plus(g,lane,t,ctx){
    if(lane.kind==='clips')return splitClip(lane,t,ctx.clip)
    const before=lane.rows.findLast(r=>r[first(lane.kind)]<=t)
    const row=before&&instant.has(lane.kind)&&lane.kind!=='camera'?dropped(before,lane.kind,t):
        seed(lane.kind,ctx,t,g,lane.channel)
    return insert(g,lane,row)
}
export function createLane(g,kind,time,ctx,channel){
    const groups=g[kind]??=[]
    if(sections.has(kind)){
        const base=kind==='objects'||kind==='variants'?[ctx.node]:kind==='properties'?[ctx.node,channel]:[channel]
        groups.push([...base,[seed(kind,ctx,0,g,channel)]])
        return {id:kind+'/'+(groups.length-1),index:0}
    }
    const lane={id:kind,kind,rows:groups}
    if(kind==='clips'&&groups.length)return splitClip(lane,time,ctx.clip)
    return insert(g,lane,seed(kind,ctx,time,g))
}
export function operation(data,selection,fn){
    const draft=structuredClone(data)
    const chosen=fn(draft,picked(lanes(draft),selection),selection?.index)
    const text=encode(validate(draft))
    check(new TextEncoder().encode(text).length<=1048576,tr('时间轴大于 1 MiB，未应用','Timeline exceeds 1 MiB. Changes were not applied.'))
    const lane=picked(lanes(draft),chosen)
    const time=lane?.rows[chosen.index]?fit(startOf(lane,chosen.index),draft.duration):undefined
    return {text,chosen,time}
}
