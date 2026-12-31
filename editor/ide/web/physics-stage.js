import {tr,el,guard,toast} from './core.js'
import {move} from './camera.js'
import {projector} from './rig-geometry.js'
import {camera,pose,pick} from './physics-space.js'
import {renderer} from './physics-render.js'
import {overlay} from './physics-overlay.js'

/** Pointer input uses the same view parameters as both rendering backends.
 * Only pointer up commits the draft pose. Cancelling preserves the asset. */
export function viewport(v,stage){
    const display=renderer(stage,draw)
    const cursor=el('canvas','ph-overlay')
    cursor.setAttribute('aria-label',tr('三维刚体和关节','3D bodies and joints'))
    stage.append(cursor)
    const ctx=cursor.getContext('2d')
    let drag,view,poses=[],targets=[]
    function draw(){
        if(!v.current()||!v.data||!v.camera)return
        const w=cursor.clientWidth,h=cursor.clientHeight
        if(!w||!h)return
        const ratio=Math.min(2,devicePixelRatio)
        const width=Math.round(w*ratio),height=Math.round(h*ratio)
        if(width!==cursor.width)cursor.width=width
        if(height!==cursor.height)cursor.height=height
        poses=v.data.bodies.map((b,i)=>pose(b,v.frame,i))
        const target=drag?.target
        let preview=v
        if(target&&drag.value){
            const rows=v.data[target.group].slice()
            rows[target.index]={...rows[target.index],[target.field]:drag.value}
            preview={...v,data:{...v.data,[target.group]:rows}}
        }
        if(target?.group==='bodies'&&drag.value)poses[target.index].p=drag.value
        view=projector(v.camera,w,h)
        ctx.setTransform(ratio,0,0,ratio,0,0)
        ctx.clearRect(0,0,w,h)
        const wire=!display.draw(v,poses,width,height)
        targets=overlay(ctx,preview,view,poses,wire)
        if(target&&drag.value){
            ctx.font='12px monospace'
            const p=view.screen(drag.value)
            if(p){
                ctx.fillStyle='#11151bf0';ctx.fillRect(p.x+8,p.y-27,176,22)
                ctx.fillStyle='#ffe2ad';ctx.fillText(drag.value.map(x=>x.toFixed(3)).join('  '),p.x+14,p.y-12)
            }
        }
    }
    const resize=new ResizeObserver(()=>{
        if(v.data&&v.camera?.auto)v.camera=camera(v.data,-1,null,stage.clientWidth,stage.clientHeight)
        draw()
    })
    resize.observe(stage)
    function handle(x,y){
        return targets.findLast(t=>Math.hypot(t.x-x,t.y-y)<=13)
    }
    function down(e){
        if(drag||!view||!v.data||!e.isPrimary)return
        e.preventDefault()
        v.pause()
        const x=e.offsetX,y=e.offsetY
        const target=e.button===0&&!e.shiftKey?handle(x,y):null
        if(target)v.select(target.group,target.index)
        drag={id:e.pointerId,x,y,view,target,camera:v.camera,source:v.source,
            pan:e.button!==0||e.shiftKey}
        cursor.setPointerCapture(e.pointerId)
    }
    cursor.onpointerdown=down
    cursor.oncontextmenu=e=>e.preventDefault()
    cursor.onpointermove=e=>{
        if(!drag){
            cursor.style.cursor=handle(e.offsetX,e.offsetY)?'move':'grab'
            return
        }
        if(drag.id!==e.pointerId)return
        const dx=e.offsetX-drag.x,dy=e.offsetY-drag.y
        if(!drag.moved&&Math.hypot(dx,dy)<4)return
        drag.moved=true
        const t=drag.target
        if(t){
            if(!v.tab.editable||v.time>0||drag.source!==v.source)return
            drag.value=drag.view.drag(t.p,dx,dy,e.altKey,e.ctrlKey||e.metaKey)
        }else v.camera={...drag.camera,auto:false,...move(drag.camera,dx,dy,1,drag.pan)}
        draw()
    }
    cursor.onpointerup=guard(e=>{
        if(!drag||drag.id!==e.pointerId)return
        const {x,y,target,value,moved,source,pan}=drag
        drag=null
        if(source!==v.source)return
        if(target&&value){
            if(v.time>0)return
            v.change((_,doc)=>{doc[target.group][target.index][target.field]=value})
        }else if(target&&moved&&v.time>0)toast(tr('回到起点后可以调整刚体和锚点','Rewind to adjust bodies and anchors'))
        else if(!target&&!pan&&!moved){
            const i=pick(v.camera,cursor.clientWidth,cursor.clientHeight,x,y,poses)
            v.select(i<0?'world':'bodies',i)
        }
        draw()
    })
    cursor.onpointercancel=()=>{drag=null;draw()}
    cursor.onwheel=e=>{
        e.preventDefault()
        if(!v.camera||drag)return
        v.camera={...v.camera,auto:false,...move(v.camera,0,0,Math.exp(Math.max(-.5,Math.min(.5,e.deltaY*.0012))))}
        draw()
    }
    cursor.ondblclick=()=>{if(v.group==='bodies')home(true)}
    function home(selected=false){
        if(!v.data)return
        const index=selected&&v.group==='bodies'?v.index:-1
        v.camera=camera(v.data,index,v.frame,stage.clientWidth,stage.clientHeight,true)
        draw()
    }
    return {draw,home,reset(){drag=null},close(){resize.disconnect();display.close()}}
}
