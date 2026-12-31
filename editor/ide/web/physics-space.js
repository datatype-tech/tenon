import {zero,one} from './physics-data.js'

export const add=(a,b,s=1)=>a.map((x,k)=>x+b[k]*s)
export const sub=(a,b)=>add(a,b,-1)
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
export const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u]
export const unit=a=>a.map(x=>x/(Math.hypot(...a)||1))
export const xyz=(q,x)=>add(add(x,cross(q,x),2*q[3]),cross(q,cross(q,x)),2)
export const inverse=([x,y,z,w])=>[-x,-y,-z,w]
const multiply=(a,b)=>[...add(add(cross(a,b),a,b[3]),b,a[3]),a[3]*b[3]-dot(a,b)]

/** Euler input is in degrees, applied in local X, Y, Z order just like the engine. */
export function quaternion(angles=zero){
    return angles.reduce((q,degrees,k)=>{
        const theta=degrees*Math.PI/360,a=[0,0,0,Math.cos(theta)]
        a[k]=Math.sin(theta)
        return multiply(a,q)
    },[0,0,0,1])
}

export function pose(b,frame,i){
    const data=frame?.bodies,j=i*7
    const p=data?data.slice(j,j+3):b.position??zero
    const q=data?data.slice(j+3,j+7):quaternion(b.rotation)
    const box=!b.shape||b.shape==='box'
    const r=b.radius??.25
    const h=box?(b.size??one).map(x=>x/2):[r,r+(b.shape==='capsule'?(b.length??.5)/2:0),r]
    return {p,q,h,box,r:box?Math.min(.042,Math.min(...h)*.23):r}
}

export function anchor(j,d,poses,other=false){
    const pivot=other&&j.type==='distance'?j.other:j.pivot??zero
    const i=d.bodies.findIndex(b=>b.id===(other?j.b:j.a))
    if(i<0||!poses?.[i])return pivot
    const b=d.bodies[i],{p,q}=poses[i]
    const offset=xyz(inverse(quaternion(b.rotation)),sub(pivot,b.position??zero))
    return add(p,xyz(q,offset))
}

/** Fit rotated corners to the actual viewport. Keep the active rig large on a phone.
 * Explicit Home always includes the floor and any other static supports. */
export function camera(doc,only,frame,w,h,manual=false){
    const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x)
    const mobile=!manual&&h>w&&doc.bodies.some(b=>b.mode!=='static')
    const points=[]
    for(const [i,b] of doc.bodies.entries()){
        if(only>=0&&only!==i)continue
        const shape=pose(b,frame,i),{p,q,h:half}=shape
        if(mobile&&b.mode==='static'&&half[0]>6*half[1]&&half[2]>4*half[1])continue
        for(let j=0;j<8;j++){
            const point=add(p,xyz(q,half.map((x,k)=>j&(1<<k)?x:-x)))
            points.push(point)
            for(let k=0;k<3;k++){
                min[k]=Math.min(min[k],point[k])
                max[k]=Math.max(max[k],point[k])
            }
        }
    }
    const target=add(min,max).map(x=>x/2)
    const size=Math.max(.1,...sub(max,min))
    const dir=unit([.45,.48,1.53]),{right,up}=basis({target:zero,pos:dir})
    const aspect=w&&h?w/h:1,focal=1/Math.tan(42*Math.PI/360)
    let distance=.16
    for(const point of points){
        const d=sub(point,target)
        const sx=Math.abs(dot(d,right))/Math.max(1,aspect)
        const sy=Math.abs(dot(d,up))/Math.max(1,1/aspect)
        distance=Math.max(distance,dot(d,dir)+Math.max(sx,sy)*focal*1.21)
    }
    return {pos:add(target,dir,distance),target,fov:42,size,auto:!manual}
}

export function basis(camera){
    const forward=unit(sub(camera.target,camera.pos)),right=unit(cross(forward,[0,1,0]))
    return {forward,right,up:cross(right,forward)}
}

function ball(p,d,r,y){
    const v=add(p,[0,-y,0]),b=dot(v,d),det=b*b-dot(v,v)+r*r
    if(det<0)return Infinity
    const t=-b-Math.sqrt(det)
    return t<0?Infinity:t
}

function hit(shape,eye,dir){
    const {p,q,box,r,h}=shape
    const start=xyz(inverse(q),sub(eye,p)),d=xyz(inverse(q),dir)
    if(box){
        let near=0,far=Infinity
        for(let i=0;i<3;i++){
            if(Math.abs(d[i])<1e-9){
                if(Math.abs(start[i])>h[i])return Infinity
                continue
            }
            const a=(-h[i]-start[i])/d[i],b=(h[i]-start[i])/d[i]
            near=Math.max(near,Math.min(a,b))
            far=Math.min(far,Math.max(a,b))
        }
        return far>=near?near:Infinity
    }
    const length=h[1]-r
    let t=ball(start,d,r,length)
    if(!length)return t
    t=Math.min(t,ball(start,d,r,-length))
    const [x,y,z]=start,[u,v,w]=d
    const a=u*u+w*w,b=x*u+z*w,det=b*b-a*(x*x+z*z-r*r)
    if(a<1e-10||det<0)return t
    const u0=(-b-Math.sqrt(det))/a
    return u0>=0&&Math.abs(y+v*u0)<=length?Math.min(t,u0):t
}

/** Pick the closest solid collider using the exact capsule or oriented box. */
export function pick(camera,w,h,x,y,poses){
    const {forward,right,up}=basis(camera)
    const k=2*Math.tan(camera.fov*Math.PI/360)/Math.min(w,h)
    const ray=unit(add(add(forward,right,(x-w/2)*k),up,(h/2-y)*k))
    let index=-1,depth=Infinity
    for(const [i,item] of poses.entries()){
        const d=hit(item,camera.pos,ray)
        if(d<depth){index=i;depth=d}
    }
    return index
}
