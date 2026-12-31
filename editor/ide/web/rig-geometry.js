/** Perspective projection and view-plane dragging share the engine's vertical FOV. */
import {rounded} from './rig-data.js'
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0)
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u]
const unit=a=>a.map(x=>x/(Math.hypot(...a)||1))

export function projector(camera,w,h){
    const from=camera.pos||camera.eye
    const f=unit(sub(camera.target,from))
    const r=unit(cross(f,camera.up||[0,1,0])),u=cross(r,f)
    const size=Math.min(w,h)
    function scale(depth){
        return size/(camera.orthoHeight||2*depth*Math.tan(camera.fov*Math.PI/360))
    }
    function screen(p){
        const delta=sub(p,from),z=dot(f,delta)
        if(z<=.00001)return
        const k=scale(z)
        return {x:w/2+dot(r,delta)*k,y:h/2-dot(u,delta)*k,z}
    }
    function drag(point,dx,dy,depth,snap){
        const k=scale(dot(f,sub(point,from)))
        return point.map((x,i)=>{
            const d=depth?-dy*f[i]:(dx*r[i]-dy*u[i])
            const value=x+d/k
            return rounded(snap?Math.round(value*20)/20:value)
        })
    }
    return {screen,drag}
}

export function chain(nodes,head,tip){
    const result=[]
    for(let i=tip;i>=0&&nodes[i]&&result.length<32;i=nodes[i].parent){
        result.push(i)
        if(i===head)return result
    }
    return [head]
}
