import {tr,api,clamp,debounce} from './core.js'
import {move} from './camera.js'

/** Use the same ray tracer for orbit feedback. Only request a new small
 * frame when the last one finished. Pointer up always submits the full view. */
export function gestures(stage,t,render,present,caption,pause) {
    const {shot}=t
    const zoom=debounce(render,160)
    let mode=0,drag,working=false,last=0
    const distance=g=>Math.max(1,Math.hypot(g.primary.x-g.extra.x,g.primary.y-g.extra.y))
    const point=e=>({id:e.pointerId,x:e.clientX,y:e.clientY})
    function lens(source,dx,dy,scale,pan) {
        const {pos,target}=move(source,dx,dy,scale,pan,.0001)
        return {pos,target,fov:clamp(t.lens.fov||38,1,175)}
    }
    function camera(g){
        if(g.extra)return lens(g.lens,0,0,clamp(g.span/distance(g),.2,5),false)
        return lens(g.lens,g.primary.x-g.x,g.primary.y-g.y,1,g.pan)
    }
    async function preview(g) {
        if(working||drag!==g||!stage.isConnected)return
        working=true
        const revision=g.step
        try {
            const frame=await api('model',{path:t.path,width:320,...shot,camera:camera(g)})
            if(drag===g&&stage.isConnected)present(frame)
        }catch{} /** The committed request displays errors. */
        finally{
            working=false
            if(drag===g&&revision!==g.step)requestAnimationFrame(()=>preview(g))
        }
    }
    stage.oncontextmenu=e=>e.preventDefault()
    stage.onpointerdown=e=>{
        if(!t.lens||e.target.closest('.floating'))return
        if(!drag)drag={primary:point(e),x:e.clientX,y:e.clientY,lens:shot.camera||t.lens,
            pan:mode===1||e.button===1||e.shiftKey,step:0}
        else if(!drag.extra&&drag.primary.id!==e.pointerId){
            drag.lens=camera(drag)
            drag.extra=point(e)
            drag.span=distance(drag)
        }else return
        stage.setPointerCapture(e.pointerId)
        e.preventDefault()
    }
    function update(e){
        if(drag?.primary.id===e.pointerId)drag.primary=point(e)
        else if(drag?.extra?.id===e.pointerId)drag.extra=point(e)
        else return false
        return true
    }
    stage.onpointermove=e=>{
        if(!update(e))return
        const g=drag
        const motion=g.extra?Math.abs(g.span-distance(g)):Math.hypot(e.clientX-g.x,e.clientY-g.y)
        if(!g.step&&motion<3)return
        if(!g.step)pause()
        g.step++
        caption.textContent=(g.extra?tr('双指缩放','Pinch to zoom'):g.pan?tr('平移','Translation'):tr('环绕','Orbit'))+tr('   ·   松开以精修','   ·   Release to refine')
        if(performance.now()-last>=70){last=performance.now();preview(g)}
    }
    stage.onpointerup=e=>{
        if(!update(e))return
        if(drag.step){shot.camera=camera(drag);render()}
        drag=null
    }
    stage.onpointercancel=()=>{if(drag?.step)render();drag=null}
    stage.onwheel=e=>{
        if(!t.lens||drag||e.target.closest('.floating'))return
        e.preventDefault()
        pause()
        shot.camera=lens(shot.camera||t.lens,0,0,Math.exp(clamp(e.deltaY,-180,180)*.0014),false)
        zoom()
    }
    return value=>{mode=value}
}
