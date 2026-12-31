import {tr,el,span,btn,clamp} from './core.js'
import {frameRegion} from './frame-quality.js'
import {heatmap,pixel} from './frame-heat.js'

/** Pick once in output pixels. Keep this rectangle fixed when seeking between
 * generated and rendered images, including when the modal changes size.
 */
export function regionPicker(change,jump,pause){
    const root=el('details','frame-region')
    const title=el('summary'),tools=el('div','row frame-bounds')
    const views=el('div','frame-maps'),view=el('div','frame-region-view stack'),stage=el('div','frame-map-stage')
    const image=el('img'),outline=el('span','frame-rectangle')
    const hint=span(tr('拖动框选，坐标以左上角为原点。','Drag to select. Coordinates start at the top left.'),'small muted')
    const fields={}
    let width,height,box,drag
    const heat=heatmap(jump,set)
    for(const [key,label] of [['x','X'],['y','Y'],['w',tr('宽','W')],['h',tr('高','H')]]){
        const group=el('label','row small'),input=fields[key]=el('input','frame-coord-'+key)
        input.type='number'
        input.min=key==='x'||key==='y'?0:1
        input.step=1
        input.onchange=()=>{
            const n=input.valueAsNumber
            if(!input.reportValidity()||!Number.isInteger(n)){input.value=box[key];return}
            const next={...box,[key]:n}
            next.w=clamp(next.w,1,width-next.x)
            next.h=clamp(next.h,1,height-next.y)
            set(next)
        }
        group.append(span(label),input)
        tools.append(group)
    }
    const reset=btn('Scan',tr('恢复全图','Reset to whole frame'),()=>set(),tr('全图','Full'),'solid frame-full',14)
    tools.append(reset)
    image.alt=tr('当前帧的分析区域','Measurement area for the current frame')
    image.draggable=false
    stage.classList.add('frame-crop')
    stage.append(image,outline)
    view.append(stage,hint)
    views.append(view,heat.root)
    root.append(title,tools,views)
    function draw(p){
        Object.assign(outline.style,{left:100*p.x/width+'%',top:100*p.y/height+'%',
            width:100*p.w/width+'%',height:100*p.h/height+'%'})
    }
    function set(p,notify=true){
        box=frameRegion(width,height,p)
        const full=box.w===width&&box.h===height
        title.textContent=tr('分析区域','Region')+' · '+(full?tr('全图','Full')+' · ':'')+box.w+' × '+box.h
        reset.disabled=full
        fields.x.max=width-1
        fields.y.max=height-1
        fields.w.max=width-box.x
        fields.h.max=height-box.y
        for(const [key,node] of Object.entries(fields))node.value=box[key]
        draw(box)
        if(notify)change()
    }
    function selection(e){
        const [x,y]=pixel(stage,e,width,height)
        return {x:Math.min(drag.x,x),y:Math.min(drag.y,y),w:Math.abs(x-drag.x)+1,h:Math.abs(y-drag.y)+1}
    }
    stage.onpointerdown=e=>{
        if(drag||e.button!==0||!image.naturalWidth)return
        pause()
        stage.setPointerCapture(e.pointerId)
        const [x,y]=pixel(stage,e,width,height)
        drag={x,y,id:e.pointerId}
        draw(selection(e))
    }
    stage.onpointermove=e=>{if(drag?.id===e.pointerId)draw(selection(e))}
    stage.onpointerup=e=>{
        if(drag?.id!==e.pointerId)return
        const next=selection(e)
        drag=null
        set(next)
    }
    stage.onlostpointercapture=e=>{
        if(drag?.id===e.pointerId){drag=null;draw(box)}
    }
    return {root,heat,area:()=>box,
        picture(item){if(item&&image.getAttribute('src')!==item.url)image.src=item.url},
        load(take){
            drag=null
            root.open=false
            image.removeAttribute('src')
            if(!take)return
            width=take.width
            height=take.height
            stage.style.width=Math.max(16,Math.round(215*width/height))+'px'
            set(undefined,false)
        }
    }
}
