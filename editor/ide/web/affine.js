import {tr} from './project-language.js'
/** Tenon stores row-major 3×4 matrices and uses T · Rz · Ry · Rx · S.
 * Recover channel values only for matrices that TML can represent exactly. */
const dot=(a,b)=>a.reduce((v,n,i)=>v+n*b[i],0)
const scale=(a,s)=>a.map(n=>n*s)
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])
const col=(m,i)=>[m[i],m[i+4],m[i+8]]
const columns=m=>[0,1,2].map(i=>col(m,i))
const round=n=>+n.toFixed(9)
export const origin=m=>col(m,3)
export function average(points){
    return [0,1,2].map(i=>round(points.reduce((v,p)=>v+p[i],0)/points.length))
}
export function localMatrix(parent,world){
    const [x,y,z]=columns(parent)
    const determinant=dot(x,cross(y,z))
    if(!Number.isFinite(determinant)||Math.abs(determinant)<1e-12)
        throw Error(tr('目标父实体缩放过小，无法计算局部变换','Target parent scale too small for a local transform'))
    const offset=origin(world).map((n,i)=>n-origin(parent)[i])
    const target=[...columns(world),offset]
    return [cross(y,z),cross(z,x),cross(x,y)].flatMap(row=>target.map(axis=>dot(row,axis)/determinant))
}
export function decompose(matrix) {
    if(!matrix.every(Number.isFinite))throw Error(tr('实体变换无效','Invalid entity transform'))
    const basis=columns(matrix),size=basis.map(v=>Math.hypot(...v))
    if(size.some(n=>n<1e-9))throw Error(tr('缩放过小，无法分解变换','Scale too small to decompose'))
    if(dot(cross(basis[0],basis[1]),basis[2])<0)size[0]*=-1
    const [x,y,z]=basis.map((v,i)=>scale(v,1/size[i]))
    if(Math.max(Math.abs(dot(x,y)),Math.abs(dot(x,z)),Math.abs(dot(y,z)))>0.00001)
        throw Error(tr('此变换包含剪切，无法保留世界姿态。请先统一父实体的各轴缩放','Shear prevents preserving the world pose. Use uniform parent scaling first'))
    const h=Math.hypot(x[0],x[1])
    const ry=Math.atan2(-x[2],h)
    const rx=h>1e-7?Math.atan2(y[2],z[2]):Math.atan2(-z[1],y[1])
    const rz=h>1e-7?Math.atan2(x[1],x[0]):0
    return {pos:origin(matrix).map(round),rot:[rx,ry,rz].map(n=>round(n*180/Math.PI)),size:size.map(round)}
}
export function relativeTo(view,item,parent){
    const model=view.byName
    const m=localMatrix(model.get(parent).world,model.get(item.name).world)
    const desired=decompose(m),before=model.get(item.name).local
    /** Plain translations should preserve original Euler channels and signs. */
    if(before.every((n,i)=>i%4===3||Math.abs(n-m[i])<=1e-6*Math.max(1,Math.abs(n))))return {pos:desired.pos}
    return desired
}
