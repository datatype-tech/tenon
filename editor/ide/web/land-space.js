import {height,clamp} from './land-grid.js'

export const initial=()=>({yaw:.58,pitch:.66,zoom:1,x:0,z:0,plan:false})
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
export const center=g=>(g.low+g.high)*.5

/** Orthographic camera shared by the GL renderer, stroke hit testing and path handles. */
export function camera(g,c,w,h){
    const yaw=c.plan?0:c.yaw,pitch=c.plan?Math.PI/2:c.pitch
    const a=Math.cos(yaw),b=Math.sin(yaw),u=Math.cos(pitch),v=Math.sin(pitch)
    const right=[a,0,-b],up=[-b*v,u,-a*v],front=[b*u,v,a*u]
    const focus=[c.x,c.focus??center(g),c.z]
    const ext=g.span*(Math.abs(a)+Math.abs(b))
    const rise=Math.max(.05*g.span,g.high-g.low)
    const pixels=.91*c.zoom*Math.min(w/ext,h/(ext*v+rise*u))
    const depth=g.span*3+rise*2
    function project(pos){
        const p=[pos[0]-focus[0],pos[1]-focus[1],pos[2]-focus[2]]
        return [w*.5+dot(p,right)*pixels,h*.5-dot(p,up)*pixels,dot(p,front)]
    }
    function unproject(x,y,level){
        const s=(x-w*.5)/pixels,t=(h*.5-y)/pixels
        const d=(level-focus[1]-t*up[1])/front[1]
        return [focus[0]+right[0]*s+up[0]*t+front[0]*d,level,
            focus[2]+right[2]*s+up[2]*t+front[2]*d]
    }

    /** Clip the viewing ray to the patch before tracing from the camera side. */
    function pick(x,y){
        const p=unproject(x,y,focus[1]),half=g.span*.5
        let lo=(g.low-focus[1])/v,hi=(g.high-focus[1])/v
        for(const axis of [0,2]){
            const d=front[axis]
            if(Math.abs(d)<1e-12){
                if(Math.abs(p[axis])>half)return null
                continue
            }
            const a=(-half-p[axis])/d,b=(half-p[axis])/d
            lo=Math.max(lo,Math.min(a,b))
            hi=Math.min(hi,Math.max(a,b))
        }
        if(hi<lo)return null
        const point=t=>[clamp(p[0]+front[0]*t,-half,half),focus[1]+v*t,clamp(p[2]+front[2]*t,-half,half)]
        const gap=t=>{
            const [x,y,z]=point(t)
            return y-height(g,x,z)
        }
        const eps=g.span*1e-10
        if(Math.abs(gap(hi))<=eps)return point(hi)
        if(gap(hi)<0)return null
        const count=Math.max(1,Math.ceil((hi-lo)*u*g.cells/g.span*3))
        let prev=hi
        for(let i=1;i<=count;i++){
            const t=i===count?lo:hi-(hi-lo)*i/count
            if(gap(t)<=eps){
                let a=t,b=prev
                for(let j=0;j<20;j++){
                    const m=(a+b)*.5
                    if(gap(m)>0)b=m
                    else a=m
                }
                return point((a+b)*.5)
            }
            prev=t
        }
        return null
    }
    const matrix=[
        ...right.map(x=>x*2*pixels/w),...up.map(x=>x*2*pixels/h),...front.map(x=>-x/depth)
    ]
    return {right,up,front,focus,matrix,project,unproject,pick,pixels,w,h}
}

export function pan(c,view,dx,dy){
    const a=view.unproject(0,0,0),b=view.unproject(dx,dy,0)
    c.x+=a[0]-b[0]
    c.z+=a[2]-b[2]
}
