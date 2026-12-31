import {tr,el,clamp} from './core.js'
import {cardWidth,cardHeight,position,outputId} from './paint-model.js'
import {card,sendY,outputHeight} from './paint-card.js'
import {swatches} from './paint-swatch.js'

const ns='http://www.w3.org/2000/svg'
const curve=(x,y,u,v)=>{
    const dx=Math.max(46,Math.abs(u-x)*.42)
    return 'M'+x+' '+y+' C'+(x+dx)+' '+y+' '+(u-dx)+' '+v+' '+u+' '+v
}

/** One virtual plane serves keyboard navigation, touch and pointer drags. */
export function surfaceCanvas(host,v){
    const plane=el('div','paint-plane'),svg=document.createElementNS(ns,'svg')
    const cards=new Map(),wires=[]
    const camera={x:0,y:0,scale:1}
    let drag,images,previous
    host.tabIndex=0
    host.append(plane)
    host.setAttribute('aria-label',tr('节点画布','Node canvas'))
    function render(){
        const {x,y,scale}=camera
        plane.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
        host.style.backgroundPosition=x+'px '+y+'px'
        const step=20*scale*(scale<.45?3:scale<.72?2:1)
        host.style.backgroundSize=step+'px '+step+'px'
        v.zoom.textContent=Math.round(scale*100)+'%'
    }
    function center(){
        return {x:(host.clientWidth/2-camera.x)/camera.scale-cardWidth/2,
            y:(host.clientHeight/2-camera.y)/camera.scale-cardHeight/2}
    }
    function zoom(factor,x=host.clientWidth/2,y=host.clientHeight/2){
        const scale=clamp(camera.scale*factor,.10,2)
        camera.x=x+(camera.x-x)*scale/camera.scale
        camera.y=y+(camera.y-y)*scale/camera.scale
        camera.scale=scale
        render()
    }
    function focus(id){
        const all=cards.has(id)?[cards.get(id)]:[...cards.values()]
        if(!all.length||!host.clientWidth)return
        const x=Math.min(...all.map(n=>n.x)),y=Math.min(...all.map(n=>n.y))
        const w=Math.max(...all.map(n=>n.x+cardWidth))-x,h=Math.max(...all.map(n=>n.y+n.height))-y
        const s=clamp(Math.min((host.clientWidth-48)/w,(host.clientHeight-42)/h),.10,id?1.15:1)
        camera.x=(host.clientWidth-w*s)/2-x*s
        camera.y=(host.clientHeight-h*s)/2-y*s
        camera.scale=s
        render()
    }
    function move(c,x,y){
        c.x=x;c.y=y
        c.node.style.transform='translate('+x+'px,'+y+'px)'
    }
    function lines(){
        for(const [a,b,dy,line] of wires)line.setAttribute('d',curve(a.x+cardWidth,a.y+sendY,b.x,b.y+dy))
    }
    function highlight(){
        for(const [id,c] of cards){
            c.node.classList.toggle('selected',id===v.selected)
            c.node.classList.toggle('linking',id===v.link)
            c.node.querySelector('[data-port=out]')?.setAttribute('aria-pressed',v.link===id)
        }
        for(const [a,b,,line] of wires)line.classList.toggle('hot',a.id===v.selected||b.id===v.selected)
        host.classList.toggle('wiring',!!v.link)
    }
    function draw(){
        cards.clear();wires.length=0;drag=null
        plane.replaceChildren(svg);svg.replaceChildren()
        const {nodes,outputs}=v.graph
        const view=v.info
        const signature=JSON.stringify(nodes.map(({x,y,...other})=>other))
        if(signature!==previous){images=swatches(view.order);previous=signature}
        const sink={id:outputId,outputs},entries=[...nodes,sink]
        view.edges=new Set(entries.flatMap(n=>Object.values(n===sink?outputs:{a:n.a,b:n.b,c:n.c})))
        for(const [i,n] of entries.entries()){
            const c=card(view,n,images.get(n.id),v)
            if(n===sink){
                const points=[...cards.values()],x=Math.max(...points.map(p=>p.x))+244
                const ys=points.map(p=>p.y)
                move(c,x,(Math.min(...ys)+Math.max(...ys)+cardHeight-outputHeight)/2)
            }else{
                const p=position(n,i)
                move(c,p.x,p.y)
            }
            c.id=n.id
            cards.set(n.id,c);plane.append(c.node)
        }
        for(const n of entries){
            const target=cards.get(n.id)
            for(const [k,dy] of Object.entries(target.ys)){
                const from=cards.get(n===sink?outputs[k]:n[k])
                if(!from)continue
                const line=document.createElementNS(ns,'path')
                line.style.stroke=from.color
                svg.append(line);wires.push([from,target,dy,line])
            }
        }
        render();lines();highlight()
    }
    host.onwheel=e=>{
        e.preventDefault()
        const rect=host.getBoundingClientRect()
        zoom(Math.exp(-e.deltaY*.0017),e.clientX-rect.left,e.clientY-rect.top)
    }
    host.onpointerdown=e=>{
        if(e.button!==0||!e.isPrimary)return
        const id=e.target.closest('.paint-card')?.dataset.id
        const port=e.target.closest('[data-port]')
        if(port&&port.dataset.port!=='out')return
        const p=cards.get(id)??camera
        drag={id,p,x:p.x,y:p.y,mx:e.clientX,my:e.clientY,pointer:e.pointerId,port}
        if(port){port.setPointerCapture(e.pointerId);return}
        host.focus({preventScroll:true});host.setPointerCapture(e.pointerId)
    }
    host.onpointermove=e=>{
        if(!drag||drag.pointer!==e.pointerId)return
        const {id,x,y,mx,my,p,port}=drag,dx=e.clientX-mx,dy=e.clientY-my
        if(!drag.moved&&Math.hypot(dx,dy)<4)return
        drag.moved=true
        if(port){
            if(!drag.line){
                if(host.hasPointerCapture(e.pointerId))host.releasePointerCapture(e.pointerId)
                port.releasePointerCapture(e.pointerId)
                host.setPointerCapture(e.pointerId)
                const line=drag.line=document.createElementNS(ns,'path')
                line.style.stroke=p.color;line.classList.add('hot');svg.append(line)
                v.start(id)
            }
            const rect=host.getBoundingClientRect()
            drag.line.setAttribute('d',curve(x+cardWidth,y+sendY,
                (e.clientX-rect.left-camera.x)/camera.scale,(e.clientY-rect.top-camera.y)/camera.scale))
        }else if(!id){
            camera.x=x+dx;camera.y=y+dy;render()
        }else if(id!==outputId){
            move(p,Math.round(x+dx/camera.scale),Math.round(y+dy/camera.scale));lines()
        }
    }
    host.onpointerup=e=>{
        if(!drag||drag.pointer!==e.pointerId)return
        const {id,p,moved,port,line}=drag
        drag=null
        if(line){
            line.remove()
            const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.paint-port')
            if(target&&target.dataset.port!=='out')v.press(target.closest('.paint-card').dataset.id,target.dataset.port)
            else v.start('')
        }else if(port)return
        else if(!moved||id===outputId)v.select(id||outputId)
        else if(id)v.move(id,p.x,p.y)
    }
    host.onlostpointercapture=e=>{
        if(drag?.pointer!==e.pointerId||host.hasPointerCapture(e.pointerId))return
        drag=null;v.start('');draw()
    }
    return {draw,focus,zoom,highlight,center}
}
