import {tr,el,clamp} from './core.js'
import {carryRows} from './grid-carry.js'
import {cellLevels,clusters,tierColor} from './grid-tiers.js'

/** Reject invalid dimensions before any pan, zoom or selection math. */
export function regionData(world){
    const rows=world?.regions
    if(world?.version!==1||!Array.isArray(rows)||!rows.length||rows.length>1024)
        throw Error(tr('需要版本 1 的分区文件，支持 1 至 1024 个区域','Expected a version 1 partition with 1–1024 regions'))
    carryRows(world.carry)
    return rows.map(row=>{
        const {name,x=0,z=0,radius,level,files=[],layers=[]}=row
        if(typeof name!=='string'||typeof level!=='string'||![x,z,radius].every(Number.isFinite)||
            Math.max(Math.abs(x),Math.abs(z),radius)>1e9||radius<1e-8||
            !Array.isArray(files)||files.length>8192||files.some(f=>typeof f!=='string')||
            !Array.isArray(layers)||layers.length>64||layers.some(l=>typeof l?.name!=='string'||typeof l.level!=='string'))
            throw Error(tr('区域数据有误 · ','Invalid region · ')+name)
        return {name,x,z,radius,level,files,layers}
    })
}

/** Top view in world metres. Pointer coordinates use CSS pixels even at high device density. */
export function gridMap(host,rows,grid,choose){
    const canvas=el('canvas','grid-canvas')
    canvas.tabIndex=0
    canvas.setAttribute('aria-label',tr('分区地图。点击选择，拖动平移，滚轮缩放，方向键切换','Partition map. Click to select, drag to pan, scroll to zoom or use arrow keys.'))
    const ctx=canvas.getContext('2d'),size=grid?.options?.cell
    if(size!==undefined&&(!Number.isFinite(size)||size<.25||size>1e5))throw Error(tr('无效的分区边长','Invalid partition size'))
    const groups=clusters(grid)
    const cells=Array.isArray(grid?.cells)?grid.cells.slice(0,1024):[]
    const delta=r=>size?size/2:r.radius
    const low=axis=>Math.min(...rows.map(r=>r[axis]-delta(r)))
    const high=axis=>Math.max(...rows.map(r=>r[axis]+delta(r)))
    const minX=low('x'),minZ=low('z'),dx=high('x')-minX,dz=high('z')-minZ
    let cx,cz,zoom,scale,view,drag,index=0,overlay
    const x=v=>(v-cx)*scale+view.width/2
    const y=v=>(v-cz)*scale+view.height/2
    function row(r,i){
        const px=x(r.x),py=y(r.z),w=scale*delta(r)
        if(px+w<0||py+w<0||px-w>view.width||py-w>view.height)return
        ctx.beginPath()
        if(size)ctx.rect(px-w,py-w,w*2,w*2)
        else ctx.arc(px,py,w,0,Math.PI*2)
        ctx.fillStyle=!overlay&&i===index?'#ff835b32':'#59748b1e'
        ctx.fill()
        ctx.strokeStyle=!overlay&&i===index?'#ff8964':'#677d8e40'
        ctx.lineWidth=i===index?1.7:.9
        ctx.stroke()
        ctx.fillStyle=!overlay&&i===index?'#ffbd8e':'#9badbb80'
        ctx.fillRect(px-1,py-1,2,2)
        if(w>37){
            ctx.font='10px monospace'
            ctx.fillText(String(i+1).padStart(2,'0'),px-w+6,py-w+14)
        }
    }
    function paint(){
        view=canvas.getBoundingClientRect()
        if(!view.width||!view.height)return
        const density=Math.min(2,devicePixelRatio||1)
        canvas.width=Math.round(view.width*density)
        canvas.height=Math.round(view.height*density)
        ctx.scale(density,density)
        scale=.88*zoom*Math.min(view.width/dx,view.height/dz)
        rows.forEach((r,i)=>{if(i!==index)row(r,i)})
        row(rows[index],index)
        if(overlay)return overlay.draw(ctx,x,y,scale)
        const active=cellLevels(groups,rows[index].layers)
        for(const c of cells){
            if(!c?.lo||!c.hi)continue
            const on=active.get(c.name)
            const left=x(c.lo[0]),top=y(c.lo[2])
            const width=Math.max(3,x(c.hi[0])-left),height=Math.max(3,y(c.hi[2])-top)
            const color=tierColor[on]||'#6e7883'
            ctx.fillStyle=color+(on!==undefined?'44':'20')
            ctx.strokeStyle=color
            ctx.lineWidth=1.1
            ctx.fillRect(left,top,width,height)
            ctx.strokeRect(left,top,width,height)
        }
        const selected=rows[index]
        ctx.beginPath()
        ctx.arc(x(selected.x),y(selected.z),selected.radius*scale,0,2*Math.PI)
        ctx.setLineDash([4,4])
        ctx.strokeStyle='#ffb1749e'
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle='#ff9e79'
        ctx.beginPath()
        ctx.arc(x(selected.x),y(selected.z),4,0,2*Math.PI)
        ctx.fill()
    }
    function fit(){
        zoom=1;cx=minX+dx/2;cz=minZ+dz/2
        paint()
    }
    function zoomAt(amount,px=0,py=0){
        if(!scale)return
        const prior=zoom
        zoom=clamp(zoom*amount,.5,32)
        cx+=px*(1-prior/zoom)/scale
        cz+=py*(1-prior/zoom)/scale
        paint()
    }
    canvas.onwheel=e=>{
        e.preventDefault()
        zoomAt(e.deltaY>0?.8:1.25,e.offsetX-view.width/2,e.offsetY-view.height/2)
    }
    canvas.onpointerdown=e=>{
        if(drag||e.button!==0)return
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,cx,cz}
        canvas.setPointerCapture(e.pointerId)
    }
    canvas.onpointermove=e=>{
        if(e.pointerId!==drag?.id)return
        cx=drag.cx-(e.clientX-drag.x)/scale
        cz=drag.cz-(e.clientY-drag.y)/scale
        paint()
    }
    canvas.onpointerup=e=>{
        if(e.pointerId!==drag?.id)return
        const tap=Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6
        drag=null
        if(!tap)return
        if(overlay&&scale)return overlay.move(cx+(e.offsetX-view.width/2)/scale,cz+(e.offsetY-view.height/2)/scale)
        let distance=Infinity,target=index
        rows.forEach((r,i)=>{
            const d=Math.hypot(x(r.x)-e.offsetX,y(r.z)-e.offsetY)
            if(d<=r.radius*scale&&d<distance){target=i;distance=d}
        })
        choose(target)
    }
    canvas.onlostpointercapture=e=>{if(e.pointerId===drag?.id)drag=null}
    canvas.onkeydown=e=>{
        const d={ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1}[e.key]
        if(d){
            e.preventDefault()
            if(overlay)overlay.step(d)
            else choose(clamp(index+d,0,rows.length-1))
        }
    }
    host.append(canvas)
    const observer=new ResizeObserver(paint)
    observer.observe(canvas)
    fit()
    return {fit,zoomAt,select:i=>{index=i;paint()},preview:value=>{overlay=value;paint()},
        close:()=>observer.disconnect()}
}
