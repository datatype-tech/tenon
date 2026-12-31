/** Incoming segments use the Film sampling rules in animation/curves.bid,
 * cinematic/camera.bid and cinematic/objects.bid. Rotation uses quaternion
 * slerp at runtime, so its three Euler keys do not make independent curves. */
import {decompose} from './affine.js'
import {fields,round,handles} from './timeline-format.js'

export const canEase=lane=>['look','mix','properties'].includes(lane.kind)
export const channelsFor=lane=>fields(lane).flatMap(([name,kind,lo,hi],slot)=>{
    if(!['number','vec'].includes(kind)||lane.kind==='objects'&&slot===2)return []
    return [{slot,name,lo:lo??-1e8,hi:hi??1e8,axes:kind==='vec'?lane.kind==='properties'?'RGB':'XYZ':''}]
})
export function incoming(kind,row) {
    if(kind==='camera')return row[6]?'step':'cubic'
    if(kind==='objects')return row[5]?'step':'smooth'
    return row[2]
}
export function ease(lane,i,mode){
    const row=lane.rows[i]
    if(!canEase(lane)){
        row[lane.kind==='camera'?6:5]=mode==='step'
    }else{
        row[2]=mode
        if(mode==='bezier')row[3]??=[...handles]
        else row.length=3
    }
}
const cubic=(a,b,t)=>3*(1-t)*(1-t)*t*a+3*(1-t)*t*t*b+t*t*t
function solve(x1,x2,u){
    if(u<=0||u>=1||x1===1/3&&x2===2/3)return u
    let lo=0,hi=1
    for(let i=0;i<32;i++){
        const t=(lo+hi)*.5,x=cubic(x1,x2,t)
        if(x===u)return t
        if(x<u)lo=t
        else hi=t
    }
    return (lo+hi)*.5
}
export function bezier([x1,y1,x2,y2],u){
    if(x1===y1&&x2===y2)return u
    return cubic(y1,y2,solve(x1,x2,u))
}
function slope(points,i){
    const prev=points[i-1],p=points[i],next=points[i+1]
    if(!prev||!next||p.mode!=='cubic'||next.mode!=='cubic')return 0
    const l=(p.v-prev.v)/(p.t-prev.t),r=(next.v-p.v)/(next.t-p.t)
    return !Number.isFinite(l)||!Number.isFinite(r)||l*r<=0?0:2/(1/l+1/r)
}
export function series(lane,channel,axis=0){
    const {kind}=lane
    const out=lane.rows.map(r=>({t:r[0],v:(channel.axes?r[channel.slot][axis]:r[channel.slot])??0,mode:incoming(kind,r)}))
    for(let i=1;i<out.length;i++){
        const a=out[i-1],b=out[i],scale=b.v===a.v?0:(b.t-a.t)/((b.v-a.v)*3)
        if(b.mode==='bezier')b.h=lane.rows[i][3]
        if(b.mode==='smooth')b.h=[1/3,0,2/3,1]
        if(b.mode==='cubic')b.h=[1/3,slope(out,i-1)*scale,2/3,1-slope(out,i)*scale]
    }
    return out
}
export function at(points,t) {
    let lo=0,hi=points.length
    while(lo+1<hi){
        const mid=(lo+hi)>>1
        if(points[mid].t<=t)lo=mid
        else hi=mid
    }
    const a=points[lo],b=points[lo+1]
    if(!b||b.mode==='step'||t<=a.t)return a.v
    const u=(t-a.t)/(b.t-a.t)
    return a.v+(b.v-a.v)*(b.h?bezier(b.h,u):u)
}
export function write(row,channel,axis,v){
    const n=round(Math.min(channel.hi,Math.max(channel.lo,v)))
    if(channel.axes)row[channel.slot][axis]=n
    else row[channel.slot]=n
}
/** Inserting a position key must not reset the actor's orientation. */
function orientation(angles){
    const [x,y,z]=angles.map(a=>a*Math.PI/360)
    const cx=Math.cos(x),cy=Math.cos(y),cz=Math.cos(z),sx=Math.sin(x),sy=Math.sin(y),sz=Math.sin(z)
    return [sx*cy*cz-cx*sy*sz,cx*sy*cz+sx*cy*sz,cx*cy*sz-sx*sy*cz,cx*cy*cz+sx*sy*sz]
}
function rotated(a,b,t){
    if(!b||b[5]||t<=a[0])return a[2].slice()
    const p=orientation(a[2]),q=orientation(b[2])
    const dot=p.reduce((sum,n,i)=>sum+n*q[i],0)
    const u=(t-a[0])/(b[0]-a[0]),blend=u*u*(3-2*u)
    const theta=Math.acos(Math.min(1,Math.abs(dot)))
    const weight=w=>Math.abs(dot)<.9995?Math.sin(w*theta)/Math.sin(theta):w
    const v=p.map((n,i)=>n*weight(1-blend)+(dot<0?-1:1)*q[i]*weight(blend))
    const [x,y,z,w]=v.map(n=>n/Math.hypot(...v))
    return decompose([1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y),0,
        2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x),0,
        2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y),0]).rot
}
export function interpolated(lane,t){
    const prev=lane.rows.findLast(r=>r[0]<=t)||lane.rows[0]
    const row=structuredClone(prev)
    row[0]=t
    if(lane.kind==='camera')row[6]=false
    if(lane.kind==='objects'){
        row[2]=rotated(prev,lane.rows[lane.rows.indexOf(prev)+1],t)
        row[5]=false
    }
    for(const channel of channelsFor(lane))for(let i=0;i<(channel.axes.length||1);i++){
        write(row,channel,i,at(series(lane,channel,i),t))
    }
    return row
}

/** Split an incoming Bézier at the playhead with de Casteljau subdivision.
 * Only keep the split if both local handle pairs fit the Film unit square. */
function halves(h,u){
    const t=solve(h[0],h[2],u)
    const lerp=(a,b)=>a+(b-a)*t
    const left=[],right=[]
    for(let k=0;k<2;k++){
        const p=lerp(0,h[k]),q=lerp(h[k],h[k+2]),r=lerp(h[k+2],1)
        const s=lerp(p,q),v=lerp(q,r),m=lerp(s,v)
        if(m<1e-10||m>1-1e-10)return
        left[k]=p/m;left[k+2]=s/m
        right[k]=(v-m)/(1-m);right[k+2]=(r-m)/(1-m)
    }
    if([...left,...right].some(v=>v<-1e-8||v>1+1e-8))return
    return [left,right].map(points=>points.map(v=>round(Math.max(0,Math.min(1,v)))))
}
export function splitValue(lane,t){
    const row=interpolated(lane,t)
    if(!canEase(lane))return row
    const i=lane.rows.findIndex(r=>r[0]>t)
    if(i<1)return row
    const a=lane.rows[i-1],b=lane.rows[i]
    row[2]=b[2];row.length=3
    if(b[2]!=='bezier')return row
    const split=halves(b[3],(t-a[0])/(b[0]-a[0]))
    row[3]=split?.[0]||b[3].slice()
    if(split)b[3]=split[1]
    return row
}
