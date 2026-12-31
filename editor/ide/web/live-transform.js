import {tr} from './project-language.js'
import {oriented} from './axis-math.js'

const dot=(a,b)=>a.reduce((sum,n,i)=>sum+n*b[i],0)
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])
export function matrix({pos,rot,size}){
    const {axes}=oriented(rot)
    return Array.from({length:12},(_,i)=>i%4===3?pos[i>>2]:axes[i%4][i>>2]*size[i%4])
}

/** Match engine.core.math3. Reflections use a signed X scale. Never turn shear into rotation. */
export function components(m){
    const pos=[m[3],m[7],m[11]]
    const a=[0,1,2].map(i=>[m[i],m[i+4],m[i+8]])
    const size=a.map(u=>Math.hypot(...u))
    if(size.some(s=>!Number.isFinite(s)||s<1e-9))return {pos}
    if(dot(cross(a[0],a[1]),a[2])<0)size[0]*=-1
    const [u,v,w]=a.map((axis,i)=>axis.map(x=>x/size[i]))
    if([dot(u,v),dot(v,w),dot(u,w)].some(n=>Math.abs(n)>1e-7))return {pos}
    const c=Math.hypot(u[0],u[1]),y=Math.atan2(-u[2],c)
    const x=c>1e-9?Math.atan2(v[2],w[2]):0
    const z=c>1e-9?Math.atan2(u[1],u[0]):Math.atan2(-v[0],v[1])
    return {pos,rot:[x,y,z].map(n=>n*180/Math.PI),size}
}

export const rounded=n=>Number(n.toPrecision(10))

/** Keep the original matrix when only translation changes, including shear and reflected axes. */
export function moved(prior,fields){
    if(!Object.values(fields).every(v=>v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e8)))
        throw Error(tr('请填写有效的三轴数值','Enter a valid value for each axis'))
    if(fields.size?.some(n=>Math.abs(n)<1e-8))throw Error(tr('缩放不能为零','Scale cannot be zero'))
    const before=components(prior)
    if(fields.rot&&['rot','size'].some(key=>fields[key].some((v,i)=>v!==rounded(before[key][i]))))
        return matrix(fields)
    const after=prior.slice()
    fields.pos.forEach((v,i)=>{if(v!==rounded(before.pos[i]))after[4*i+3]=v})
    return after
}

const close=(a,b)=>a.every((n,i)=>Math.abs(n-b[i])<=1e-8*Math.max(1,Math.abs(n),Math.abs(b[i])))
export function differences(local,values){
    const now=components(local)
    if(!now.rot)throw Error(tr('此变换含剪切或退化轴，无法用 TML 三轴变换表示','This transform contains shear or a collapsed axis and cannot be represented by a TML transform.'))
    const prior={pos:values.pos??[0,0,0],size:values.size??[1,1,1],rot:values.rot??[0,0,0]}
    const fields={}
    if(!close(prior.pos,now.pos))fields.pos=now.pos.map(rounded)
    if(!close(matrix({...prior,pos:now.pos}),local)){
        for(const key of ['rot','size'])if(!close(now[key],prior[key]))fields[key]=now[key].map(rounded)
    }
    return fields
}
