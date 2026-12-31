import {tr,btn,el,span,base,bytes,typeOf,names,clamp,fileIcon,icon} from './core.js'
import {width,height,arrangeLinks,routes} from './link-index.js'

function svg(tag,attrs={}){
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v)
    return node
}
export const glyph=n=>n.missing?icon('CircleAlert',16):n.file?fileIcon(n.file):icon('Package',16)
export const kind=n=>n.missing?tr('缺失','Missing'):names[typeOf(n.file)]||n.kind?.toUpperCase()||'SDK'
export const weight=n=>n.missing?'':n.size==null?tr('大小未知','Unknown size'):bytes(n.size)
/** In portrait, fold each side into a list. Draw the wires outside the
 * cards so that even deeply shared dependencies keep their arrowheads. */
function stackLinks(positions){
    for(const side of [-1,1]){
        const rows=[...positions.values()].filter(p=>Math.sign(p.col)===side)
        rows.sort((a,b)=>Math.abs(a.col)-Math.abs(b.col)||a.y-b.y)
        for(const [i,p] of rows.entries()){
            p.x=p.col*22
            p.y=side*(i+1)*86
        }
    }
}
function link(a,b,narrow){
    if(narrow){
        const side=a.col+b.col<0?1:-1
        const x=a.x+side*width*.5,end=b.x+side*width*.5
        const mid=(side>0?Math.max(x,end):Math.min(x,end))+side*58
        return svg('path',{d:`M${x} ${a.y} C${mid} ${a.y},${mid} ${b.y},${end} ${b.y}`,'marker-end':'url(#link-tip)'})
    }
    const direct=b.x>a.x
    const start=a.x+(direct?width/2:-width/2),end=b.x+(direct?-width/2:width/2)
    const off=direct?Math.max(26,(end-start)*.47):-Math.min(84,Math.abs(a.y-b.y)*.3+46)
    const y=a.y+(direct?0:11),z=b.y+(direct?0:11)
    const d=a.x===b.x?`M${start} ${y} C${start+off} ${y},${start+off} ${z},${start} ${z}`:
        `M${start} ${y} C${start+off} ${y},${end-off} ${z},${end} ${z}`
    return svg('path',{d,'marker-end':'url(#link-tip)'})
}
function card(v,n){
    const box=btn(null,n.id,()=>v.select(n.id),'','link-card stack')
    box.dataset.resource=n.id
    const top=el('div','row')
    const label=span('','fill link-filename truncate')
    label.append(el('bdi','',base(n.id)))
    top.append(glyph(n),label)
    const bottom=el('div','row')
    bottom.append(span(kind(n),'small'),span(weight(n),'small muted fill'),
        icon('ArrowRight',12),span(String(n.outgoing.size),'small'))
    box.append(top,bottom)
    if(n.id===v.root)box.classList.add('central')
    if(n.missing||n.issues.length)box.classList.add('broken')
    box.ondblclick=()=>v.center(n.id)
    box.onkeydown=e=>{
        if(e.key==='Enter'&&e.shiftKey){e.preventDefault();v.center(n.id)}
    }
    return box
}
export function network(v,host,scaleLabel,notice){
    const world=el('div','link-world')
    const cards=new Map(),paths=new Map(),touches=new Map()
    let scale=1,x=0,y=0,positions,narrow,drag=false
    host.append(world)
    function place(){
        world.style.transform=`translate(${x}px,${y}px) scale(${scale})`
        scaleLabel.textContent=Math.round(scale*100)+'%'
    }
    function fit(force=false){
        if(!positions?.size||!host.clientWidth||!host.clientHeight)return
        const p=[...positions.values()]
        const [l,r]=[Math.min(...p.map(d=>d.x)),Math.max(...p.map(d=>d.x))]
        const [t,b]=[Math.min(...p.map(d=>d.y)),Math.max(...p.map(d=>d.y))]
        const best=Math.min((host.clientWidth-(narrow?112:32))/(r-l+width),(host.clientHeight-30)/(b-t+height))
        scale=clamp(best,force ? .1 : narrow ? .74 : .58,1)
        const center=scale>best&&!force
        x=host.clientWidth*.5-(center?0:(l+r)*.5*scale)
        y=host.clientHeight*.5-(center?0:(t+b)*.5*scale)
        place()
    }
    function zoom(factor,atX=host.clientWidth/2,atY=host.clientHeight/2){
        const prev=scale
        scale=clamp(scale*factor,.1,3)
        x=atX-(atX-x)*scale/prev;y=atY-(atY-y)*scale/prev
        place()
    }
    function select(){
        const to=v.direction==='incoming'?[]:routes(v.all,v.root,'outgoing',v.selected)
        const from=v.direction==='outgoing'?[]:routes(v.all,v.root,'incoming',v.selected).reverse()
        const path=from.length&&(!to.length||from.length<to.length)?from:to
        const line=new Map(path.map((k,i)=>[k,i]))
        for(const [id,c] of cards)c.setAttribute('aria-pressed',id===v.selected)
        for(const [wire,node] of paths){
            const hot=line.has(wire.from)&&line.get(wire.to)===line.get(wire.from)+1
            node.classList.toggle('route',hot)
            node.classList.toggle('related',wire.from===v.selected||wire.to===v.selected)
            if(hot)node.parentNode.append(node)
        }
    }
    function draw(){
        const layout=arrangeLinks(v.all,v.root,v.depth,v.direction)
        positions=layout.positions
        narrow=host.clientWidth<=490
        if(narrow)stackLinks(positions)
        paths.clear();cards.clear()
        const wires=svg('svg',{width:1,height:1,'aria-hidden':true})
        const tip=svg('marker',{id:'link-tip',viewBox:'0 0 8 8',refX:7,refY:4,markerWidth:6,
            markerHeight:6,orient:'auto-start-reverse'})
        tip.append(svg('path',{d:'M0 0L8 4L0 8Z',fill:'#9b9faa'}))
        wires.append(tip);world.replaceChildren(wires)
        for(const pair of layout.wires){
            const node=link(positions.get(pair.from),positions.get(pair.to),narrow)
            const dst=v.all.get(pair.to)
            if(dst.missing)node.classList.add('broken')
            wires.append(node);paths.set(pair,node)
        }
        for(const [key,p] of positions){
            const b=card(v,v.all.get(key))
            b.style.left=p.x-width*.5+'px';b.style.top=p.y-height*.5+'px'
            b.onfocus=()=>{
                if(!b.matches(':focus-visible'))return
                const px=x+p.x*scale,py=y+p.y*scale
                x+=clamp(px,width*scale*.5,host.clientWidth-width*scale*.5)-px
                y+=clamp(py,height*scale*.5,host.clientHeight-height*scale*.5)-py
                place()
            }
            world.append(b);cards.set(key,b)
        }
        notice.textContent=positions.size+tr(' 文件 · ',' files · ')+layout.wires.length+tr(' 连线',' link')+
            (layout.omitted||layout.hidden?tr(' · 另有 ',' · Plus ')+layout.omitted+tr(' 文件、',' files and ')+layout.hidden+tr(' 连线未展开',' hidden links'):'')
        select();fit()
    }
    host.onwheel=e=>{
        e.preventDefault()
        const r=host.getBoundingClientRect()
        zoom(Math.exp(-clamp(e.deltaY,-500,500)*.0016),e.clientX-r.left,e.clientY-r.top)
    }
    host.onpointerdown=e=>{
        if(e.button!==0||touches.size>1)return
        touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
        if(touches.size===1)drag=false
    }
    host.onpointermove=e=>{
        const old=touches.get(e.pointerId)
        if(!old)return
        const dx=e.clientX-old.x,dy=e.clientY-old.y
        if(!drag&&Math.hypot(dx,dy)<5)return
        drag=true
        if(!host.hasPointerCapture(e.pointerId))host.setPointerCapture(e.pointerId)
        if(touches.size>1){
            const other=[...touches.values()].find(p=>p!==old)
            const before=Math.hypot(old.x-other.x,old.y-other.y)
            const r=host.getBoundingClientRect()
            if(before>1)zoom(Math.hypot(e.clientX-other.x,e.clientY-other.y)/before,other.x-r.left,other.y-r.top)
        }else{x+=dx;y+=dy;place()}
        touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
    }
    host.onpointerup=host.onpointercancel=e=>touches.delete(e.pointerId)
    host.onlostpointercapture=e=>{if(e.target===host)touches.delete(e.pointerId)}
    host.onpointerleave=e=>{if(!host.hasPointerCapture(e.pointerId))touches.delete(e.pointerId)}
    host.addEventListener('click',e=>{if(drag&&e.detail){e.preventDefault();e.stopPropagation()}},true)
    const resize=new ResizeObserver(()=>{
        if(!positions||!v.all.has(v.root))return
        if(narrow!==(host.clientWidth<=490))draw()
        else fit()
    })
    resize.observe(host)
    return {zoom,draw,select,fit:()=>fit(true),dispose:()=>resize.disconnect()}
}
