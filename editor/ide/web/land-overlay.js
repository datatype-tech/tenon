import {clamp,ground,height,normal} from './land-grid.js'
import {curve} from './land-trails.js'
import {painting} from './land-brush.js'
import {cellColor,rgb} from './land-surface.js'
import {walkOverlay} from './land-walk-view.js'

const saved=new WeakMap()
function raster(v,g){
    const map=document.createElement('canvas'),n=g.cells,data=v.preview??v.data
    map.width=map.height=n
    const ctx=map.getContext('2d')
    for(let z=0;z<n;z++)for(let x=0;x<n;x++){
        const [a,b,c]=normal(g,x,z),shade=.6+.55*clamp(-a*.45+b*.73+c*.51,0,1)
        const t=g.density[z*(n+1)+x]/255
        const wet=v.water&&data.water&&g.y[z*(n+1)+x]<data.water.height
        const color=v.tool==='density'?[.04+t*.09,.06+t*.7,.08+t*.35]:wet?data.water.color:cellColor(data,g,x,z)
        ctx.fillStyle=rgb(color.map(k=>k*(wet?1:shade)))
        ctx.fillRect(x,z,1,1)
    }
    return {map,mask:v.tool==='density',water:v.water}
}

function fallback(ctx,v,g){
    const {project,pixels}=v.view
    let buffer=saved.get(g)
    if(!buffer||buffer.water!==v.water||buffer.mask!==(v.tool==='density'))saved.set(g,buffer=raster(v,g))
    const a=ground(g,0),[x,y]=project([a,0,a]),span=g.span*pixels
    ctx.drawImage(buffer.map,x,y,span,span)
    if(!v.showPlots||v.tool==='density')return
    for(const p of v.plots){
        const [x,y]=project([p.x,p.y,p.z])
        ctx.beginPath()
        ctx.arc(x,y,Math.max(1,p.size[0]*pixels*.42),0,Math.PI*2)
        ctx.fillStyle=rgb(v.data.scatter[p.layer].color)
        ctx.fill()
        ctx.strokeStyle='#17211988'
        ctx.stroke()
    }
}

function circle(ctx,x,y,r,color){
    ctx.beginPath()
    ctx.arc(x,y,r,0,Math.PI*2)
    ctx.fillStyle=color
    ctx.fill()
    ctx.lineWidth=1.6
    ctx.strokeStyle='#16202b'
    ctx.stroke()
}
function line(ctx,path,color,width=1.65){
    ctx.lineJoin='round'
    ctx.lineWidth=width+2
    ctx.strokeStyle='#14121b8c'
    ctx.stroke(path)
    ctx.lineWidth=width
    ctx.strokeStyle=color
    ctx.stroke(path)
}

function roads(ctx,v){
    const data=v.preview??v.data,project=v.view.project
    for(const [index,t] of data.trails.entries()){
        const active=v.group==='trails'&&index===v.index
        if(!active&&v.tool!=='trails')continue
        const path=new Path2D()
        for(const p of curve(t)){
            if(t.mode==='clear')p[1]=height(v.gridData,p[0],p[2])
            const [x,y]=project(p)
            path.lineTo(x,y)
        }
        line(ctx,path,active?'#ffbd76':'#ffffff9c',active?2:1)
        for(const [j,p] of t.points.entries()){
            const [x,y]=project(p)
            const selected=active&&j===v.point
            circle(ctx,x,y,selected?6:4,selected?'#ffab5f':'#fff4de')
        }
    }
}

export function overlay(ctx,v,ratio,software){
    const {w,h,project}=v.view,g=v.gridData
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.clearRect(0,0,w,h)
    if(software)fallback(ctx,v,g)
    if(v.group==='scatter'&&v.showPlots&&v.tool!=='density'&&v.tool!=='walk')for(const p of v.plots){
        if(p.layer!==v.index)continue
        const [x,y]=project([p.x,p.y,p.z])
        circle(ctx,x,y,2.8,'#ffe6ad')
    }
    roads(ctx,v)
    walkOverlay(ctx,v,software)
    if(v.pointer&&painting(v.tool)){
        const [u,,z]=v.pointer,path=new Path2D()
        const radius=Math.max(g.span/g.cells*.75,v.brush.radius)
        let down=false
        for(let i=0;i<=96;i++){
            const a=i*Math.PI/48,x=u+Math.cos(a)*radius,y=z+Math.sin(a)*radius
            if(Math.max(Math.abs(x),Math.abs(y))>g.span*.5){down=false;continue}
            const p=project([x,height(g,x,y),y])
            if(!down)path.moveTo(p[0],p[1])
            else path.lineTo(p[0],p[1])
            down=true
        }
        line(ctx,path,'#ffdc9d')
        const p=project([u,height(g,u,z),z])
        circle(ctx,p[0],p[1],2.5,'#fff')
    }
}
