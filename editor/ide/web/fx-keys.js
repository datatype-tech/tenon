import {zero,scheduled,duration} from './fx-data.js'
import {rounded} from './rig-data.js'

/** Mirror the authoring curve only to seed a new key. The Bid solver supplies each particle. */
export function valueAt(e,time){
    const tracks=e.keys
    const base={rate:e.rate??0,offset:e.offset??zero}
    if(!tracks?.length)return base
    const x=time-(e.start??0)
    const end=tracks.findIndex(k=>k.time>x)
    const j=end<0?tracks.length-1:Math.max(0,end-1)
    const a=tracks[j],b=tracks[j+1]
    const read=(k,d)=>d===3?(tracks[k].rate??base.rate):(tracks[k].offset??base.offset)[d]
    function slope(k,d){
        if(!k||k===tracks.length-1||tracks[k].ease!=='cubic'||tracks[k+1].ease!=='cubic')return 0
        const left=(read(k,d)-read(k-1,d))/(tracks[k].time-tracks[k-1].time)
        const right=(read(k+1,d)-read(k,d))/(tracks[k+1].time-tracks[k].time)
        if(!Number.isFinite(left+right)||left*right<=0)return 0
        return 2/(1/left+1/right)
    }
    function axis(d){
        const from=read(j,d)
        if(!b||x<=a.time||b.ease==='step')return from
        const to=read(j+1,d),dt=b.time-a.time,u=(x-a.time)/dt
        const s=u*u*(3-2*u)
        let v=from+(to-from)*(b.ease==='smooth'||b.ease==='cubic'?s:u)
        if(b.ease==='cubic')v+=u*(1-u)*dt*((1-u)*slope(j,d)-u*slope(j+1,d))
        return rounded(Math.min(Math.max(from,to),Math.max(Math.min(from,to),v)))
    }
    return {rate:axis(3),offset:[axis(0),axis(1),axis(2)]}
}

export const keyAt=(e,t)=>e?.keys?.findIndex(k=>Math.abs(k.time+(e.start??0)-t)<1e-5)??-1
export const canKey=(e,d,t)=>e&&scheduled(e)&&t>=(e.start??0)&&t<=(e.end??duration(d))&&
    (e.keys?.length??0)<256&&keyAt(e,t)<0

export function addKey(e,t){
    const start=e.start??0
    const entry={...valueAt(e,t),time:+(t-start).toFixed(10),ease:'smooth'}
    if(!e.keys)e.keys=[{time:0,...valueAt(e,start),ease:'linear'}]
    if(keyAt(e,t)<0){
        e.keys.push(entry)
        e.keys.sort((a,b)=>a.time-b.time)
    }
    return e.keys[keyAt(e,t)]
}
export function deleteKey(e,t){
    const i=keyAt(e,t)
    if(i<0)return
    if(e.keys.length===1){
        Object.assign(e,valueAt(e,t))
        delete e.keys
    }else{
        e.keys.splice(i,1)
        e.keys[0].time=0
    }
}
export function shiftKey(e,index,time,d){
    const before=e.keys[index-1],after=e.keys[index+1]
    if(!before)return
    const limit=after?after.time-.0001:(e.end??duration(d))-(e.start??0)
    if(limit<before.time+.0001)return
    e.keys[index].time=rounded(Math.min(limit,Math.max(before.time+.0001,time-(e.start??0))))
}
