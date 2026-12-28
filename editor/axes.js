import {projection,dragValue} from './axis-math.js'

const colors=['#ff796e','#75edac','#73baff']
const names={move:'pos',rotate:'rot',scale:'size'}
const verb={move:'平移',rotate:'旋转',scale:'缩放'}
const increment=(mode,i)=>mode==='rotate'?'15°':i===3?'10%':'0.1'

export function axes(doc,camera,preview) {
    const svg=(tag,attributes={})=>{
        const item=doc.createElementNS('http://www.w3.org/2000/svg',tag)
        for(const [k,v] of Object.entries(attributes))item.setAttribute(k,v)
        return item
    }
    const frame=doc.getElementById('frame'),label=doc.getElementById('coords')
    const overlay=svg('svg',{id:'axes'}),pivot=svg('g')
    const handles=colors.map((color,i)=>{
        const g=svg('g',{class:'axis',tabindex:-1,'data-axis':'XYZ'[i],color})
        const title=svg('title')
        const line=svg('path',{stroke:'currentColor','stroke-width':2.5,fill:'none','pointer-events':'none'})
        const hit=svg('path',{stroke:'transparent','stroke-width':16,fill:'none','pointer-events':'stroke'})
        const head=svg('path',{fill:'currentColor'})
        const text=svg('text',{fill:'currentColor','text-anchor':'middle',y:4})
        text.textContent='XYZ'[i]
        g.append(title,hit,line,head,text)
        g.onpointerdown=e=>start(e,i,g)
        g.onclick=e=>e.stopPropagation()
        pivot.append(g)
        return {g,title,line,hit,head,text}
    })
    const center=svg('path',{fill:'white',stroke:'#141518','stroke-width':1.5,'pointer-events':'none'})
    const uniform=svg('g',{class:'axis',tabindex:-1,'data-axis':'XYZ'})
    const help=svg('title')
    help.textContent='等比缩放 · 向右上方拖动放大 · Shift 对齐 10% · Esc 取消'
    uniform.append(help,svg('rect',{x:-12,y:-12,width:24,height:24,fill:'transparent'}),center)
    uniform.onpointerdown=e=>{if(mode==='scale')start(e,3,uniform)}
    uniform.onclick=e=>e.stopPropagation()
    const delta=svg('text',{'text-anchor':'middle',y:-86,fill:'#fff','pointer-events':'none'})
    pivot.append(uniform,delta)
    overlay.append(pivot)
    frame.append(overlay)
    let fields,parent,drag,origin,mode='move'
    const read=inputs=>inputs?.map(node=>node.valueAsNumber)
    function draw() {
        const valid=fields&&fields[names[mode]]?.length===3&&fields[names[mode]].every(n=>Number.isFinite(n.valueAsNumber))
        const angles=read(fields?.rot)
        origin=valid&&(mode==='move'||angles?.every(Number.isFinite))&&projection(camera,frame.getBoundingClientRect(),parent,read(fields.pos),angles,mode)
        pivot.style.display=origin?'':'none'
        if(!origin)return
        const rotate=mode==='rotate',scale=mode==='scale'
        pivot.setAttribute('transform','translate('+origin.x+' '+origin.y+')')
        uniform.style.pointerEvents=scale?'auto':'none'
        center.setAttribute('d',scale?'M-7 -7 H7 V7 H-7Z':'M-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0')
        handles.forEach(({g,title,line,hit,head,text},i)=>{
            const dir=origin.dirs[i]
            g.style.display=dir?'':'none'
            if(!dir)return
            title.textContent='XYZ'[i]+' 轴'+verb[mode]+' · Shift 对齐 '+increment(mode,i)+' · Esc 取消'
            const angle=rotate?0:Math.atan2(dir.y,dir.x)*180/Math.PI
            g.setAttribute('transform','rotate('+angle+')')
            line.setAttribute('d',rotate?dir.path:'M0 0 H60')
            hit.setAttribute('d',rotate?dir.path:'M10 0 H69')
            hit.setAttribute('stroke-width',rotate?12:16)
            head.setAttribute('d',rotate?'':scale?'M54 -5 H64 V5 H54Z':'M51 -5 L64 0 51 5Z')
            text.setAttribute('transform',rotate?'translate('+dir.label.join(' ')+')':'translate(74 0) rotate('+(-angle)+')')
        })
    }
    function start(e,i,g) {
        if(drag||e.button!==0||!origin||i!==3&&!origin.dirs[i])return
        e.preventDefault();e.stopPropagation()
        g.focus({preventScroll:true})
        g.setPointerCapture(e.pointerId)
        const dir=origin.dirs[i],inputs=fields[names[mode]],rect=frame.getBoundingClientRect()
        const lx=e.clientX-rect.left-origin.x,ly=e.clientY-rect.top-origin.y
        drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,i,g,dir,mode,inputs,base:read(inputs),
            lx,ly,degrees:0,last:dir?.angle?.(lx,ly),label:label.textContent}
        delta.setAttribute('y',origin.y<98&&origin.y<rect.height/2?Math.min(91,rect.height-origin.y-6):-Math.min(86,origin.y-13))
        g.classList.add('active')
    }
    function write(values) {
        drag.inputs.forEach((input,i)=>{
            if(values[i]===input.valueAsNumber)return
            input.value=values[i]
            input.dispatchEvent(new doc.defaultView.Event('input'))
        })
    }
    overlay.onpointermove=e=>{
        if(!drag||e.pointerId!==drag.pointer)return
        e.stopPropagation()
        const {x,y,i}=drag,dx=e.clientX-x,dy=e.clientY-y
        if(!drag.moved&&Math.hypot(dx,dy)<2)return
        drag.moved=true
        const values=dragValue(drag,dx,dy,e.shiftKey)
        if(!values?.every(Number.isFinite))return
        write(values)
        delta.textContent=i===3?'× '+Number((values[0]/drag.base[0]).toFixed(3)):
            'XYZ'[i]+'  '+Number(values[i].toFixed(3))+(mode==='rotate'?'°':'')
        label.textContent=verb[mode]+'   ·   Shift 吸附 '+increment(mode,i)+'   ·   Esc 取消'
    }
    function finish(accept) {
        if(!drag)return
        const {g,base,inputs}=drag
        if(!accept)write(base)
        g.classList.remove('active')
        label.textContent=drag.label
        drag=null
        delta.textContent=''
        if(accept&&inputs.some((n,i)=>n.valueAsNumber!==base[i]))preview()
    }
    overlay.onpointerup=e=>{if(e.pointerId===drag?.pointer)finish(true)}
    overlay.onlostpointercapture=overlay.onpointercancel=e=>{if(e.pointerId===drag?.pointer)finish(false)}
    function cancel(e) {
        if(e.key==='Escape'&&drag){e.preventDefault();e.stopImmediatePropagation();finish(false)}
    }
    const observer=new doc.defaultView.ResizeObserver(draw)
    observer.observe(frame)
    function reset() {
        finish(false)
        for(const input of Object.values(fields||{}).flat())input.removeEventListener('input',draw)
        fields=null
        draw()
    }
    function destroy() {
        reset()
        observer.disconnect();overlay.remove()
        doc.defaultView.removeEventListener('keydown',cancel,true)
        doc.defaultView.removeEventListener('pagehide',destroy)
    }
    doc.defaultView.addEventListener('keydown',cancel,true)
    doc.defaultView.addEventListener('pagehide',destroy,{once:true})
    draw()
    return {
        destroy,reset,
        visible(value){finish(false);mode=value===true?'move':value;draw()},
        bind(panel,matrix) {
            reset()
            const list=key=>Array.from(panel.querySelectorAll('input[name^="'+key+'."]'))
            if(!matrix||list('pos').length!==3)return
            fields={pos:list('pos'),rot:list('rot'),size:list('size')};parent=matrix
            for(const input of Object.values(fields).flat())input.addEventListener('input',draw)
            draw()
        }
    }
}
