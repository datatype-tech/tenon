import {tr,el,guard,clamp} from './core.js'
import {rehearse} from './hud-preview.js'
import {transform} from './hud-geometry.js'
import {position,rounded} from './hud-data.js'
import {paint,element,place,faces} from './hud-render.js'

export function canvas(v,host){
    const area=el('div','hud-area scroller fill')
    const holder=el('div','hud-frame'),board=el('div','hud-board')
    const stage=el('div','hud-surface')
    const selection=el('div','hud-handle')
    const image=el('img','hud-shot')
    image.draggable=false;image.alt=''
    const gx=el('i','hud-line x'),gy=el('i','hud-line y')
    const anchor=el('i','hud-pivot')
    const camera=faces(v,board)
    const nodes=new Map()
    const practice=rehearse(v,board,nodes)
    let drag=null,zoom=1,preview=false
    for(const edge of ['nw','n','ne','e','se','s','sw','w']){
        const knob=el('i')
        knob.dataset.edge=edge
        selection.append(knob)
    }
    board.append(image,stage,selection,gx,gy,anchor)
    holder.append(board);area.append(holder);host.append(area)
    function mark(w=v.item()){
        selection.hidden=!w||w.hidden||preview
        anchor.hidden=selection.hidden
        if(selection.hidden)return
        selection.classList.toggle('fixed',!!w.locked)
        selection.classList.toggle('compact',Math.min(w.w,w.h)*v.scale<25)
        place(selection,w,v.screen,v.scale)
        const p=position({...w,x:0,y:0,w:0,h:0},v.screen)
        anchor.style.left=p.x*v.scale+'px';anchor.style.top=p.y*v.scale+'px'
    }
    function resize(){
        if(!v.data||!board.isConnected||!area.clientWidth)return
        const [w,h]=v.screen
        const scale=zoom*Math.max(.05,Math.min((area.clientWidth-30)/w,(area.clientHeight-30)/h))
        v.scale=scale
        board.style.width=w*scale+'px';board.style.height=h*scale+'px'
        board.style.setProperty('--grid',Math.max(1,scale)*10+'px')
        for(const w of v.data.widgets){
            const n=nodes.get(w.id)
            if(n)paint(n,w,v)
        }
        if(drag?.next){paint(drag.node,drag.next,v);mark(drag.next)}else mark()
        v.zoomLabel.textContent=zoom===1?tr('适配','Fit'):Math.round(zoom*100)+'%'
    }
    const observer=new ResizeObserver(resize)
    observer.observe(area)
    function draw(){
        clear()
        nodes.clear();stage.replaceChildren()
        camera.apply()
        for(const w of v.data.widgets){
            if(w.hidden)continue
            const node=element(w)
            stage.append(node);nodes.set(w.id,node)
        }
        image.hidden=!v.photo||!v.background
        if(!image.hidden&&image.getAttribute('src')!==v.photo)image.src=v.photo
        board.classList.toggle('grid',v.grid);resize()
        if(preview)practice.refresh()
    }
    function magnify(factor){
        const prev=zoom
        zoom=factor?clamp(zoom*factor,1,8):1
        const x=(area.scrollLeft+area.clientWidth*.5)/Math.max(area.scrollWidth,1)
        const y=(area.scrollTop+area.clientHeight*.5)/Math.max(area.scrollHeight,1)
        resize()
        area.scrollLeft=x*area.scrollWidth-area.clientWidth*.5
        area.scrollTop=y*area.scrollHeight-area.clientHeight*.5
        if(prev===1&&zoom>1)nodes.get(v.selected)?.scrollIntoView({block:'center',inline:'center'})
    }
    function clear(){
        if(drag&&board.hasPointerCapture(drag.id))board.releasePointerCapture(drag.id)
        drag=null;gx.hidden=true;gy.hidden=true
    }
    function cancel(){
        if(!drag)return false
        clear();resize();v.status()
        return true
    }
    function toggle(){
        cancel()
        preview=!preview
        if(preview)practice.begin()
        else practice.clear()
        board.classList.toggle('preview',preview)
        mark()
        v.status()
        return preview
    }
    area.onwheel=e=>{
        if(!e.ctrlKey&&!e.metaKey)return
        e.preventDefault()
        magnify(e.deltaY<0?1.25:.8)
    }
    board.onpointerdown=e=>{
        if(drag||e.button!==0||!e.isPrimary)return
        if(preview)return practice.click(e)
        const edge=e.target.dataset.edge||''
        const node=edge?nodes.get(v.selected):e.target.closest('.hud-widget')
        if(!node){v.pick('');return}
        const id=node.dataset.widget
        if(v.selected!==id)v.pick(id)
        const item=v.item()
        if(!item||item.locked)return
        e.preventDefault()
        board.tabIndex=-1
        board.focus({preventScroll:true})
        board.setPointerCapture(e.pointerId)
        drag={item,edge,node,id:e.pointerId,x:e.clientX,y:e.clientY}
    }
    board.onpointermove=e=>{
        if(!drag||drag.id!==e.pointerId)return
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y
        if(!drag.next&&Math.hypot(dx,dy)<2)return
        const next=transform(drag.item,v.screen,v.data.widgets,drag.edge,dx/v.scale,dy/v.scale,
            v.snap&&!e.altKey,v.scale)
        drag.next=next.widget
        paint(drag.node,next.widget,v)
        mark(next.widget)
        gx.hidden=next.gx==null;gy.hidden=next.gy==null
        if(!gx.hidden)gx.style.left=next.gx*v.scale+'px'
        if(!gy.hidden)gy.style.top=next.gy*v.scale+'px'
        v.status(next.widget)
    }
    board.onpointerup=guard(e=>{
        if(!drag||drag.id!==e.pointerId)return
        const {item,next}=drag
        clear()
        if(!next)return
        try{v.edit(item.id,w=>Object.assign(w,next))}
        catch(error){resize();v.status();throw error}
    })
    board.onpointercancel=board.onlostpointercapture=e=>{if(drag?.id===e.pointerId)cancel()}
    board.ondblclick=e=>{
        const key=e.target.closest('.hud-widget')?.dataset.widget
        if(key&&!preview)v.pick(key,true)
    }
    board.ondragover=e=>{
        if(e.dataTransfer.types.includes('application/x-tenon-path')){
            e.preventDefault();e.dataTransfer.dropEffect='copy'
        }
    }
    board.ondrop=e=>{
        if(preview){e.preventDefault();e.stopPropagation();return}
        const path=e.dataTransfer.getData('application/x-tenon-path')
        if(!path)return
        e.preventDefault();e.stopPropagation()
        const rect=board.getBoundingClientRect()
        const at={x:rounded((e.clientX-rect.left)/v.scale),y:rounded((e.clientY-rect.top)/v.scale)}
        guard(()=>v.add('image',path,at))()
    }
    return {area,draw,mark,reflow:resize,cancel,toggle,magnify,practice,get preview(){return preview},dispose(){
        observer.disconnect()
        camera.dispose()
        clear()
    }}
}
