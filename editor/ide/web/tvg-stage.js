import {tr,clamp,el,span,btn} from './core.js'
import {tvgLens,tvgCut} from './tvg-selection.js'
import {tvgRenderer} from './tvg-gl.js'

/** Support single-pointer orbit, pinch, keyboard and selection without changing the level camera. */
function orbit(canvas,camera,refresh,pick,reset){
    const fingers=new Map()
    let moved=0
    const zoom=amount=>camera.distance=clamp(camera.distance*amount,1.06,25)
    function turn(x,y){
        camera.yaw-=x
        camera.pitch=clamp(camera.pitch+y,-1.55,1.55)
    }
    canvas.onpointerdown=e=>{
        if(e.button!==0||fingers.size>1)return
        canvas.focus({preventScroll:true})
        canvas.setPointerCapture(e.pointerId)
        moved=fingers.size?6:0
        fingers.set(e.pointerId,e)
    }
    canvas.onpointermove=e=>{
        const prev=fingers.get(e.pointerId)
        if(!prev)return
        fingers.set(e.pointerId,e)
        const x=e.clientX-prev.clientX,y=e.clientY-prev.clientY
        moved+=Math.hypot(x,y)
        if(fingers.size===1)turn(x*.009,y*.009)
        else{
            const other=[...fingers.values()].find(p=>p!==e)
            const gap=p=>Math.max(10,Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY))
            zoom(gap(prev)/gap(e))
        }
        refresh()
    }
    canvas.onlostpointercapture=e=>fingers.delete(e.pointerId)
    canvas.onpointerup=e=>{
        if(!fingers.delete(e.pointerId)||moved>=5)return
        const rect=canvas.getBoundingClientRect()
        pick((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height)
    }
    canvas.ondblclick=reset
    canvas.onwheel=e=>{
        e.preventDefault()
        zoom(Math.exp(clamp(e.deltaY*(e.deltaMode===1?.04:.0016),-.35,.35)))
        refresh()
    }
    canvas.onkeydown=e=>{
        const transform={ArrowLeft:[-.1,0],ArrowRight:[.1,0],ArrowUp:[0,-.1],ArrowDown:[0,.1]}[e.key]
        if(transform)turn(...transform)
        else if(e.key==='Home')reset()
        else if(e.key==='Enter')pick(.5,.5)
        else if(['+','=','-'].includes(e.key))zoom(e.key==='-'?1.12:.9)
        else return
        e.preventDefault()
        refresh()
    }
}

export function tvgStage(book,controls){
    const box=el('div','tvg-stage'),canvas=el('canvas'),overlay=el('div','tvg-overlay row')
    const annotation=span('','mono'),info=span('','mono tvg-engine')
    const failure=span('','tvg-warning')
    failure.hidden=true
    canvas.tabIndex=0
    canvas.setAttribute('aria-label',tr('方向键旋转，加减键缩放，回车选择中心页，Home 复位',
        'Arrow keys rotate, +/- zoom, Enter selects the center page, Home resets'))
    const home={distance:2.85,yaw:.36,pitch:.12},camera={...home}
    let renderer,lens,cut,selected=-1,mode=1,dirty=true,scheduled=0,paused=false,disposed=false
    function reset(){Object.assign(camera,home);selected=-1;refresh()}
    overlay.append(annotation,el('div','fill'),info,btn('Scan',tr('重置视角','Reset camera'),reset))
    const levels=el('div','tvg-depth tvg-tip small row')
    levels.append(span(tr('层级 0','Depth 0')),el('span','tvg-ramp'),span(String(book.depth)))
    levels.hidden=true
    box.append(canvas,overlay,failure,levels,span(tr('拖动旋转 · 滚轮缩放 · 点选分页','Drag to orbit · Scroll to zoom · Click a page'),'tvg-tip small'))
    function unavailable(message){
        failure.textContent=message
        failure.hidden=false
        canvas.style.visibility='hidden'
        annotation.textContent=''
        controls.report(null)
    }
    function render(){
        scheduled=0
        if(disposed||paused||!box.clientWidth||!box.clientHeight)return
        try{
            const scale=Math.min(devicePixelRatio,renderer.gpu?2:1,(renderer.gpu?1500:760)/Math.max(box.clientWidth,box.clientHeight))
            const w=Math.max(1,Math.round(box.clientWidth*scale)),h=Math.max(1,Math.round(box.clientHeight*scale))
            if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
            lens=tvgLens(camera,w,h)
            const plan=tvgCut(book,lens,controls.config,controls.reads())
            if(dirty||cut.selection.length!==plan.selection.length||cut.selection.some((n,i)=>plan.selection[i]!==n)){
                renderer.update(book.geometry(plan.selection))
                dirty=false
                if(!plan.selection.includes(book.nodes[selected]))selected=-1
            }
            cut=plan
            renderer.draw(lens,mode,selected)
            canvas.style.visibility=''
            failure.hidden=true
            info.textContent=(renderer.gpu?'WebGL 2':'CPU')+' · '+w+' × '+h
            annotation.textContent=cut.triangles.toLocaleString()+tr(' 三角形',' tris')
            controls.report(cut,book.nodes[selected])
        }catch(e){
            dirty=true
            unavailable(e instanceof RangeError&&e.message==='root'?tr('预算不足以容纳根页','The root exceeds the budget'):
                tr('无法显示分页，请检查网格文件或图形设备。','Unable to display pages. Check the file and graphics device.'))
        }
    }
    function refresh(){
        if(!scheduled&&!disposed)scheduled=requestAnimationFrame(render)
    }
    function start(){
        if(disposed)return
        renderer?.close()
        renderer=tvgRenderer(canvas,book.depth,()=>{
            paused=true
            unavailable(tr('图形上下文丢失，正在等待恢复。','Waiting for the graphics context to recover.'))
        },start)
        paused=false;dirty=true;refresh()
    }
    function pick(x,y){
        if(!cut||!failure.hidden||paused)return
        const id=renderer.pick(lens,clamp(Math.floor(x*canvas.width),0,canvas.width-1),
            clamp(Math.floor(y*canvas.height),0,canvas.height-1))
        selected=selected===id||!cut.selection.includes(book.nodes[id])?-1:id
        refresh()
    }
    orbit(canvas,camera,refresh,pick,reset)
    const observer=new ResizeObserver(refresh)
    start()
    observer.observe(box)
    return {box,refresh,mode(value){
        mode=value
        levels.hidden=mode!==2
        levels.nextElementSibling.hidden=mode===2
        refresh()
    },close(){
        disposed=true
        cancelAnimationFrame(scheduled)
        observer.disconnect()
        renderer?.close()
    }}
}
