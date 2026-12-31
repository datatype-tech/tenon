import {el,clamp,guard} from './core.js'
import {position} from './logic-edit.js'
import {ports,selection} from './logic-ports.js'

const width=184
const namespace='http://www.w3.org/2000/svg'
import {route} from './logic-route.js'

/** Pan and zoom in device-independent pixels. Only a completed move writes the document. */
export function canvas(host,v){
    const plane=el('div','logic-plane'),svg=document.createElementNS(namespace,'svg')
    const cards=new Map(),wires=[]
    const camera=v.tab.logicCamera??={x:20,y:20,scale:1}
    let drag,wireTop=Infinity,wireBottom=-Infinity
    host.append(plane)
    host.tabIndex=0
    function render(){
        const {x,y,scale}=camera
        plane.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
        host.style.backgroundPosition=x+'px '+y+'px'
        host.style.backgroundSize=20*scale+'px '+20*scale+'px'
        v.zoom.textContent=Math.round(scale*100)+'%'
    }
    function center(){
        return {x:(host.clientWidth/2-camera.x)/camera.scale-width/2,
            y:(host.clientHeight/2-camera.y)/camera.scale-43}
    }
    function zoom(factor,x=host.clientWidth/2,y=host.clientHeight/2){
        const scale=clamp(camera.scale*factor,.25,2)
        camera.x=x+(camera.x-x)*scale/camera.scale
        camera.y=y+(camera.y-y)*scale/camera.scale
        camera.scale=scale
        render()
    }
    function focus(id){
        const points=cards.has(id)?[cards.get(id)]:[...cards.values()]
        if(!points.length||!host.clientWidth)return
        const x=points.map(p=>p.x),y=points.map(p=>p.y)
        const all=!cards.has(id)
        const left=Math.min(...x),top=Math.min(...y,all?wireTop:Infinity)
        const w=Math.max(...x)+width-left
        const h=Math.max(...points.map(p=>p.y+p.height),all?wireBottom:-Infinity)-top
        const short=host.clientHeight<136
        const margin=short?10:56
        const scale=clamp(Math.min((host.clientWidth-48)/w,(host.clientHeight-margin)/h),.25,id?1.2:1)
        camera.x=(host.clientWidth-w*scale)/2-left*scale
        camera.y=(host.clientHeight-h*scale)/2-top*scale
        camera.scale=scale
        render()
    }
    function reveal(id,readable=false){
        const p=cards.get(id)
        if(!p)return
        const x=p.x*camera.scale+camera.x,y=p.y*camera.scale+camera.y
        if((readable&&host.clientWidth<600&&camera.scale<.68)||x<8||y<8||x+width*camera.scale>host.clientWidth-8||y+p.height*camera.scale>host.clientHeight-8)
            focus(id)
    }
    function lines(){
        wireTop=Infinity
        wireBottom=-Infinity
        const list=[...cards.values()]
        for(const [a,b,dy,end,line] of wires){
            const {d,mid}=route(list,a,b,dy,end)
            line.setAttribute('d',d)
            if(mid===undefined)continue
            wireTop=Math.min(wireTop,mid)
            wireBottom=Math.max(wireBottom,mid)
        }
    }
    function move(card,x,y){
        card.x=x;card.y=y
        card.node.style.transform='translate('+x+'px,'+y+'px)'
    }
    function draw(){
        drag=null
        cards.clear();wires.length=0
        plane.replaceChildren(svg)
        svg.replaceChildren()
        const pins=ports(v)
        for(const [i,n] of v.shown.entries()){
            const node=el('div','logic-node')
            node.dataset.id=n.id;node.dataset.op=n.op
            const card={node}
            cards.set(n.id,card)
            const {x,y}=position(n,i)
            move(card,x,y)
            pins.populate(card,n)
            plane.append(node)
        }
        pins.lines((a,b,start,end,cls)=>{
            const line=document.createElementNS(namespace,'path')
            if(cls)line.setAttribute('class',cls)
            svg.append(line)
            wires.push([cards.get(a),cards.get(b),start,end,line])
        })
        render();lines();highlight()
    }
    function highlight(){
        selection(v,cards)
        host.classList.toggle('linking',!!v.port&&v.port.edge!=='data')
        for(const [id,{node}] of cards){
            node.classList.toggle('selected',id===v.selected)
            node.classList.toggle('live',id===v.live?.values.node)
            node.dataset.probe=v.nodeMode(id)
            node.classList.toggle('ran',!v.review&&!!v.trace?.executed.has(id))
            node.classList.toggle('reviewed',v.review?.row.id===id)
            for(const p of node.querySelectorAll('.out'))p.setAttribute('aria-pressed',v.port?.id===id&&v.port.edge===p.dataset.edge)
        }
    }
    host.onwheel=e=>{
        e.preventDefault()
        const rect=host.getBoundingClientRect()
        zoom(Math.exp(-e.deltaY*.0015),e.clientX-rect.left,e.clientY-rect.top)
    }
    host.onpointerdown=e=>{
        if(e.button!==0||!e.isPrimary||e.target.closest('.logic-port'))return
        const id=e.target.closest('.logic-node')?.dataset.id
        const p=cards.get(id)??camera
        drag={id,p,x:p.x,y:p.y,mouseX:e.clientX,mouseY:e.clientY,pointer:e.pointerId}
        host.focus({preventScroll:true})
        host.setPointerCapture(e.pointerId)
    }
    host.onpointermove=e=>{
        if(!drag||drag.pointer!==e.pointerId)return
        const {id,x,y,mouseX,mouseY,p}=drag,dx=e.clientX-mouseX,dy=e.clientY-mouseY
        if(!drag.moved&&Math.hypot(dx,dy)<4)return
        drag.moved=true
        if(!id){
            camera.x=x+dx;camera.y=y+dy;render()
        }else if(v.tab.editable){
            move(p,Math.round(x+dx/camera.scale),Math.round(y+dy/camera.scale))
            lines()
        }
    }
    host.onlostpointercapture=()=>{if(drag){drag=null;draw()}}
    host.onpointerup=e=>{
        if(!drag||drag.pointer!==e.pointerId)return
        const {id,p,moved}=drag
        drag=null
        if(!moved){v.select(id);return}
        if(id&&v.tab.editable)guard(()=>{
            try{v.edit(id,{x:p.x,y:p.y})}catch(e){draw();throw e}
        })()
    }
    host.onkeydown=e=>{
        if(e.key==='Escape'){v.select();e.stopPropagation()}
        if(e.key==='Delete'&&v.selected&&v.tab.editable){
            e.preventDefault();e.stopPropagation();guard(()=>v.edit(v.selected,null))()
        }
    }
    return {draw,center,focus,zoom,highlight,reveal}
}
