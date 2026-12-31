import {tr,fail,toast} from './core.js'
import {clamp} from './land-grid.js'
import {painting,stroke} from './land-brush.js'
import {pan} from './land-space.js'
import {traceTrails} from './land-trails.js'

/** A gesture owns its source revision until release. A cancellation always discards the draft. */
export function controls(v,canvas){
    let drag=null,pinch=null
    const pointers=new Map()
    const coords=e=>{
        const r=canvas.getBoundingClientRect()
        return [e.clientX-r.left,e.clientY-r.top]
    }
    function cancel(){
        drag=pinch=null
        v.preview=v.pending=v.pointer=null
        pointers.clear()
        canvas.classList.remove('moving')
        v.draw(true)
    }
    const pinchDistance=()=>{
        const [a,b]=pointers.values()
        return Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]))
    }
    function handle(x,y){
        let min=15,hit=null
        for(const [i,t] of v.data.trails.entries())for(const [j,p] of t.points.entries()){
            const q=v.view.project(p),d=Math.hypot(x-q[0],y-q[1])
            if(d<min){min=d;hit=[i,j]}
        }
        return hit
    }
    function down(e){
        if(!v.view||!v.data||e.button>2)return
        const [x,y]=coords(e),id=e.pointerId
        canvas.focus({preventScroll:true})
        canvas.setPointerCapture(id)
        pointers.set(id,[x,y])
        if(pointers.size>=2){
            drag=null
            v.preview=v.pending=null
            pinch={zoom:v.camera.zoom,distance:pinchDistance()}
            v.draw(true)
            return
        }
        const pos=v.view.pick(x,y)
        const slide=e.button===1||e.ctrlKey||e.metaKey
        const primary=!slide&&e.button===0&&!e.altKey
        if(primary&&v.tool==='walk'&&pos){
            drag={kind:'walk',id,x,y,pos}
            return
        }
        const draw=primary&&v.tab.editable
        if(draw&&v.tool==='trails'){
            const hit=handle(x,y)
            if(hit){
                v.select('trails',...hit)
                const item=v.data.trails[hit[0]].points[hit[1]]
                drag={kind:'handle',id,x,y,item,point:hit,view:v.view}
                return
            }
            if(pos)v.appendPoint(pos)
            return
        }
        if(draw&&painting(v.tool)&&pos){
            const line=stroke(v.data,v.raw,{...v.brush,tool:v.tool},pos,e.shiftKey)
            drag={kind:'brush',id,x,y,line,view:v.view}
            v.pending=line.grid
            v.pointer=pos
            v.draw(true)
            return
        }
        drag={kind:slide||v.camera.plan?'pan':'orbit',id,x,y}
        canvas.classList.add('moving')
    }

    function move(e){
        if(!v.view||!v.data)return
        const [x,y]=coords(e)
        if(pointers.has(e.pointerId))pointers.set(e.pointerId,[x,y])
        if(pinch){
            if(pointers.size>1)v.camera.zoom=clamp(pinch.zoom*pinchDistance()/pinch.distance,.35,16)
            v.draw()
            return
        }
        if(!drag){
            v.pointer=v.view.pick(x,y)
            canvas.style.cursor=v.tool==='trails'&&handle(x,y)?'move':v.tool==='orbit'?'grab':'crosshair'
            v.overlay()
            return
        }
        if(e.pointerId!==drag.id)return
        const dx=x-drag.x,dy=y-drag.y
        if(!dx&&!dy)return
        if(drag.kind==='walk'){
            if(Math.hypot(dx,dy)<5)return
            drag.kind=v.camera.plan?'pan':'orbit'
            canvas.classList.add('moving')
        }
        if(drag.kind==='brush'){
            const p=drag.view.pick(x,y)
            if(!p)return
            drag.line.move(p)
            v.pointer=p
            v.draw(true)
        }else if(drag.kind==='handle'){
            const [i,j]=drag.point,item=drag.item,half=v.data.span/2
            const y0=item[1]
            const pos=drag.view.unproject(x,y,y0)
            const p=e.shiftKey?[item[0],y0-(y-drag.y)/drag.view.pixels,item[2]]:pos
            const next=structuredClone(v.data)
            next.trails[i].points[j]=p.map((n,k)=>k===1?
                clamp(n,v.data.base-v.data.relief,v.data.base+v.data.relief):clamp(n,-half,half))
            try{traceTrails(next)}catch{return}
            v.preview=next
            v.draw(true)
            return
        }else{
            if(drag.kind==='pan')pan(v.camera,v.view,dx,dy)
            else{
                v.camera.yaw-=dx*.009
                v.camera.pitch=clamp(v.camera.pitch+dy*.007,.15,1.56)
            }
            v.pointer=null
            v.draw()
        }
        drag.x=x;drag.y=y
    }
    function up(e){
        pointers.delete(e.pointerId)
        if(!pointers.size){pinch=null;canvas.classList.remove('moving')}
        if(e.pointerId!==drag?.id)return
        const active=drag,next=v.preview
        drag=null
        if(active.kind==='walk'){
            v.walk.pick(active.pos)
            return
        }
        v.preview=v.pending=null
        v.draw(true)
        if(active.line)v.change(d=>active.line.commit(d))
        else if(next)v.change(d=>{d.trails=next.trails})
    }
    const protect=fn=>e=>{try{fn(e)}catch(error){cancel();fail(error)}}
    canvas.onpointerdown=protect(down)
    canvas.onpointermove=protect(move)
    canvas.onpointerup=protect(up)
    canvas.onpointercancel=cancel
    canvas.onlostpointercapture=e=>{if(pointers.has(e.pointerId))cancel()}
    canvas.onpointerleave=()=>{if(!drag){v.pointer=null;v.overlay()}}
    canvas.oncontextmenu=e=>e.preventDefault()
    function escape(e){
        if(e.key!=='Escape'||!drag)return
        e.preventDefault()
        e.stopImmediatePropagation()
        cancel()
        toast(tr('已取消当前操作','Operation canceled'))
    }
    window.addEventListener('keydown',escape,true)
    window.addEventListener('blur',cancel)
    canvas.onwheel=e=>{
        if(!v.view||drag)return
        e.preventDefault()
        const c=v.camera,a=c.zoom
        c.zoom=clamp(a*Math.exp(-e.deltaY*.0014),.35,16)
        const [x,y]=coords(e)
        pan(c,v.view,(v.view.w/2-x)*(1-a/c.zoom),(v.view.h/2-y)*(1-a/c.zoom))
        v.draw()
    }
    return {cancel,close(){
        window.removeEventListener('keydown',escape,true)
        window.removeEventListener('blur',cancel)
    }}
}
