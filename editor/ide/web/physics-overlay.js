import {zero,up,limits,tint} from './physics-data.js'
import {add,sub,cross,unit,xyz,quaternion,inverse,anchor} from './physics-space.js'

const tau=2*Math.PI
const radians=angle=>angle*Math.PI/180
const ring=(p,x,y,r,a=0,b=tau)=>Array.from({length:49},(_,i)=>{
    const t=a+(b-a)*i/48
    return add(add(p,x,r*Math.cos(t)),y,r*Math.sin(t))
})

/** Render the world-space limits and drag handles over either the GL or wireframe view. */
export function overlay(ctx,v,view,poses,wire){
    const d=v.data,scale=v.camera.size,targets=[]
    const map=p=>view.screen(p)
    function line(path,color,width=1.5,dash=[]){
        ctx.beginPath()
        let next=false
        for(const p of path){
            const q=map(p)
            if(!q){next=false;continue}
            if(next)ctx.lineTo(q.x,q.y)
            else ctx.moveTo(q.x,q.y)
            next=true
        }
        ctx.strokeStyle=color
        ctx.lineWidth=width
        ctx.setLineDash(dash)
        ctx.stroke()
        ctx.setLineDash([])
    }
    function handle(p,color,group,index,field,r=6){
        const at=map(p)
        if(!at)return
        ctx.beginPath()
        ctx.arc(at.x,at.y,r,0,tau)
        ctx.fillStyle='#11171ee0'
        ctx.fill()
        ctx.lineWidth=2
        ctx.strokeStyle=color
        ctx.stroke()
        targets.push({...at,p,group,index,field})
    }
    function outline(item,i){
        const {q,p,h,r,box}=item
        const selected=v.group==='bodies'&&v.index===i
        const color=selected?'#ffb58e':tint(i,d.bodies[i])
        const position=v=>add(p,xyz(q,v))
        if(box){
            const corners=Array.from({length:8},(_,i)=>position(h.map((x,k)=>i&(1<<k)?x:-x)))
            for(let i=0;i<8;i++)for(const mask of [1,2,4])if(!(mask&i))
                line([corners[i],corners[i|mask]],color,selected?1.8:1)
        }else{
            const y=h[1]-r
            for(const sign of [-1,1]){
                const at=[0,y*sign,0]
                line(ring(at,[1,0,0],[0,0,1],r).map(position),color)
                for(const axis of [[1,0,0],[0,0,1]]){
                    line(ring(at,axis,[0,sign,0],r,0,Math.PI).map(position),color)
                    const x=add(zero,axis,sign*r)
                    line([position(add(x,up,y)),position(add(x,up,-y))],color)
                }
            }
        }
        if(selected&&v.showPath&&v.samples){
            const path=v.samples.frames.map(f=>f.bodies.slice(i*7,i*7+3))
            line(path,'#ffe1a9ce',1.4,[4,4])
        }
    }
    if(v.skeleton&&v.links&&v.time===0){
        const nodes=v.skeleton.nodes,selected=v.group==='bodies'&&d.bodies[v.index]?.bone
        for(const n of nodes){
            const parent=nodes[n.parent]
            if(parent)line([parent.position,n.position],selected===n.name?'#ffd090':'#ebeef8c9',1.6)
        }
    }
    if(wire)poses.forEach(outline)
    else if(v.group==='bodies'&&poses[v.index])outline(poses[v.index],v.index)
    for(const [i,j] of d.joints.entries()){
        const selected=v.group==='joints'&&v.index===i
        if(!selected&&!v.links)continue
        const broken=(v.frame?.joints[i*4+3]??-1)>=0
        const color=broken?'#ff657c':selected?'#ffb07c':'#8fe4df'
        const a=d.bodies.findIndex(b=>b.id===j.a),b=d.bodies.findIndex(b=>b.id===j.b)
        const p=anchor(j,d,poses),q=anchor(j,d,poses,true)
        line([poses[a].p,p],color,1.3,[4,3])
        line([poses[b].p,q],color,1.3,[4,3])
        if(!broken)line([p,q],color,2.5)
        if(j.type==='distance')handle(q,color,'joints',i,'other',selected?7:5)
        if(selected&&!broken&&['slider','swing','hinge'].includes(j.type)){
            const rotation=inverse(quaternion(d.bodies[a].rotation))
            const axis=unit(xyz(poses[a].q,xyz(rotation,j.axis??up)))
            const x=unit(cross(axis,Math.abs(axis[1])>.8?[0,0,1]:up)),y=cross(axis,x)
            const r=scale*.112
            const [lo,hi]=limits(j.type)
            const low=j.min??lo,high=j.max??hi
            if(j.type==='slider'){
                const ends=[add(p,axis,low),add(p,axis,high)]
                line(ends,color,2.4)
                for(const pt of ends)line([add(pt,y,-r*.1),add(pt,y,r*.1)],color,2)
            }else{
                line([add(p,axis,-r),add(p,axis,r)],'#e8f2ff')
                const arc=ring(p,x,y,r,radians(low),radians(high))
                line([p,...arc,p],color,2)
                const angle=v.frame?.joints[i*4+Number(j.type==='swing')]??0
                line([p,add(add(p,x,r*Math.cos(angle)),y,r*Math.sin(angle))],'#f4f7ff',2.6)
                if(j.type==='swing'){
                    const half=radians(j.cone??45)
                    const edge=ring(add(p,axis,r*Math.cos(half)),x,y,r*Math.sin(half))
                    line(edge,'#82d9f9')
                    for(let k=0;k<48;k+=8)line([p,edge[k]],'#82d9f98c')
                }
            }
        }
        handle(p,color,'joints',i,'pivot',selected?8:5)
    }
    if(v.group==='bodies'&&poses[v.index]){
        const p=poses[v.index].p
        for(const [i,c] of ['#ff7872','#74d9a4','#69a7ff'].entries()){
            const dir=[0,0,0];dir[i]=scale*.075
            line([p,add(p,dir)],c,2.8)
        }
        handle(p,'#ffe3b8','bodies',v.index,'position',7)
    }
    return targets
}
