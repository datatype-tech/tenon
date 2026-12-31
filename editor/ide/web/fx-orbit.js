import {tr,el,clamp,guard} from './core.js'
import {projector} from './rig-geometry.js'
import {move} from './camera.js'
import {valueAt,addKey,canKey,keyAt} from './fx-keys.js'
import {colors} from './fx-data.js'

export const initialCamera=()=>({pos:[1.3,1.25,4.3],target:[0,.82,0],fov:34})

/** Drag in the view plane or along the depth axis. A gesture creates one text edit. */
export function orbit(v,stage,canvas){
    const overlay=el('canvas','fx-overlay')
    stage.append(overlay)
    const ctx=overlay.getContext('2d')
    let g,point,pick,projection
    function draw(){
        const w=canvas.clientWidth,h=canvas.clientHeight
        const ratio=Math.min(2,devicePixelRatio)
        if(overlay.width!==Math.round(w*ratio))overlay.width=Math.round(w*ratio)
        if(overlay.height!==Math.round(h*ratio))overlay.height=Math.round(h*ratio)
        ctx.setTransform(ratio,0,0,ratio,0,0)
        ctx.clearRect(0,0,w,h)
        pick=null
        const item=v.data?.emitters[v.selected]
        if(!v.gizmos||!item||!w||!h)return
        projection=projector(v.camera,w,h)
        point=g?.target||valueAt(item,v.time).offset
        pick=projection.screen(point)
        if(!pick)return
        const {x,y}=pick
        const color=colors[v.selected%colors.length]
        ctx.strokeStyle=color
        ctx.fillStyle='#101215ad'
        ctx.lineWidth=1.4
        ctx.beginPath();ctx.arc(x,y,9,0,Math.PI*2);ctx.fill();ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(x-13,y);ctx.lineTo(x+13,y)
        ctx.moveTo(x,y-13);ctx.lineTo(x,y+13)
        ctx.stroke()
        if(g?.target){
            ctx.fillStyle='#f0f2f8'
            ctx.font='12px monospace'
            ctx.fillText(point.map(n=>n.toFixed(2)).join('  '),x+15,y-8)
        }
    }
    function over(event){
        if(!pick||!v.tab.editable)return false
        const rect=canvas.getBoundingClientRect()
        return Math.hypot(event.clientX-rect.left-pick.x,event.clientY-rect.top-pick.y)<15
    }
    canvas.onpointerdown=e=>{
        if(g||e.button>1||!v.data)return
        v.clearImage();v.pause()
        const item=v.data.emitters[v.selected]
        const active=over(e)&&(!item.keys||keyAt(item,v.time)>=0||canKey(item,v.data,v.time))
        g={id:e.pointerId,x:e.clientX,y:e.clientY,pan:e.button===1||e.altKey,camera:v.camera,
            start:active?point:null,projection,data:v.data,i:v.selected}
        canvas.setPointerCapture(e.pointerId)
    }
    canvas.onpointermove=e=>{
        if(!g){
            canvas.style.cursor=over(e)?'move':'grab'
            canvas.title=over(e)?tr('拖动发射点 · Shift 调整深度 · Ctrl 吸附','Drag emitter · Shift for depth · Ctrl to snap'):tr('拖动旋转 · 中键平移 · 滚轮缩放','Drag to orbit · Middle button to pan · Scroll to zoom')
            return
        }
        if(g.id!==e.pointerId)return
        const dx=e.clientX-g.x,dy=e.clientY-g.y
        if(g.start){
            g.target=g.projection.drag(g.start,dx,dy,e.shiftKey,e.ctrlKey||e.metaKey)
            draw()
        }else{
            v.camera={...move(g.camera,dx,dy,1,g.pan),fov:34}
            v.draw()
        }
    }
    function end(e,apply){
        if(!g||e.pointerId!==g.id)return
        const item=g
        g=null
        if(!apply)v.camera=item.camera
        if(apply&&item.target&&item.data===v.data&&v.selected===item.i)v.change(next=>{
            const slot=next.keys?addKey(next,v.time):next
            slot.offset=item.target
        })
        v.draw()
    }
    canvas.onpointerup=guard(e=>end(e,true))
    canvas.onlostpointercapture=e=>end(e,false)
    canvas.onwheel=e=>{
        if(g||!v.data)return
        e.preventDefault()
        v.clearImage()
        v.camera={...move(v.camera,0,0,Math.exp(clamp(e.deltaY*.001,-.6,.6))),fov:34}
        v.draw()
    }
    return draw
}
