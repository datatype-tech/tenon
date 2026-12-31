import {tr,el,span,icon,clamp,guard} from './core.js'
import {connect,mutate,title} from './motion-data.js'

const W=180,H=80
function svg(tag,attrs={}){
    const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for(const [key,value] of Object.entries(attrs))n.setAttribute(key,value)
    return n
}
/** Clip each curve at the edge of the source and destination cards. */
function end(x,y,a,b,gap=0){
    const dx=a-x,dy=b-y
    const f=1/Math.max(Math.abs(dx)/(W/2+gap),Math.abs(dy)/(H/2+gap),.001)
    return [x+dx*f,y+dy*f]
}
function curve(a,b,n,avoid,side=1){
    const x=a.x+W/2,y=a.y+H/2,X=b.x+W/2,Y=b.y+H/2
    const length=Math.max(1,Math.hypot(x-X,y-Y))
    const bend=(54+n*70+Math.max(0,length-365)*.25)*side
    const u=(x+X)/2+(y-Y)*bend/length,v=(y+Y)/2+(X-x)*bend/length
    const [x1,y1]=end(x,y,u,v),[x2,y2]=end(X,Y,u,v,5)
    const angle=Math.atan2(y2-v,x2-u)*180/Math.PI
    if(avoid){
        const midX=(x1+x2+2*u)/4,midY=(y1+y2+2*v)/4
        if(avoid.some(p=>p!==a&&p!==b&&Math.abs(p.x+W/2-midX)<W/2+15&&Math.abs(p.y+H/2-midY)<H/2+15))
            return curve(a,b,n,null,0)
    }
    return {d:'M'+x1+' '+y1+'Q'+u+' '+v+' '+x2+' '+y2,
        tip:'translate('+x2+' '+y2+') rotate('+angle+')',
        tag:'translate('+((x1+x2+2*u)/4)+' '+((y1+y2+2*v)/4)+')'}
}
export function board(view,root) {
    const layer=el('div','machine-layer'),wires=svg('svg',{width:1,height:1})
    let x=0,y=0,k=1,drag,nodes=[],cards=[],edges=[],manual=false,turned=false
    root.tabIndex=0
    root.append(layer)
    const place=()=>{
        layer.style.transform='translate('+x+'px,'+y+'px) scale('+k+')'
        root.style.backgroundPosition=x+'px '+y+'px'
        view.scale.textContent=Math.round(k*100)+'%'
    }
    function size(nodes){
        const left=Math.min(...nodes.map(n=>n.x)),top=Math.min(...nodes.map(n=>n.y))
        const w=Math.max(...nodes.map(n=>n.x))+W-left,h=Math.max(...nodes.map(n=>n.y))+H-top
        const inset=root.clientWidth<520?28:54
        const scale=Math.min((root.clientWidth-inset)/w,(root.clientHeight-76)/h)
        return {left,top,w,h,scale}
    }
    /** A tall panel can show the graph top-to-bottom. Keep authored positions
     * in graph space. Only the delta of a drag goes back through the inverse. */
    const project=p=>({x:p.y*1.24,y:p.x*.52})
    function fit(){
        if(!nodes.length||!root.clientWidth||!root.clientHeight)return
        const simple=size(nodes.map(n=>n.original))
        const tall=size(nodes.map(n=>project(n.original)))
        const overlaps=nodes.some((n,i)=>nodes.slice(0,i).some(p=>{
            const dx=Math.abs(n.original.x-p.original.x),dy=Math.abs(n.original.y-p.original.y)
            return dy*1.24<W+10&&dx*.52<H+10
        }))
        turned=root.clientWidth<570&&tall.scale>simple.scale*1.09&&!overlaps
        for(const n of nodes){
            const pos=turned?project(n.original):n.original
            n.x=pos.x;n.y=pos.y
        }
        layout()
        const {left,top,w,h,scale}=turned?tall:simple
        k=clamp(scale,.25,1.15)
        x=(root.clientWidth-w*k)/2-left*k;y=(root.clientHeight-h*k)/2-top*k-8
        manual=false
        place()
    }
    function zoom(f,a=root.clientWidth/2,b=root.clientHeight/2) {
        const next=clamp(k*f,.2,2.5)
        x=a-(a-x)*next/k;y=b-(b-y)*next/k;k=next;manual=true;place()
    }
    function layout(){
        cards.forEach((card,i)=>{
            const node=nodes[i]
            card.style.transform='translate('+node.x+'px,'+node.y+'px)'
        })
        for(const e of edges){
            const p=curve(e.from,e.to,e.n,edges.length<512?nodes:null)
            e.link.setAttribute('d',p.d);e.hit.setAttribute('d',p.d)
            e.tip.setAttribute('transform',p.tip)
            e.tag.setAttribute('transform',p.tag)
        }
    }
    function draw(){
        const {states,entry,transitions}=view.data
        const anchors=[...states]
        const any=transitions.find(e=>e.from==='*')
        if(any){
            const target=states.find(s=>s.name===any.to)
            const ax=Math.min(...states.map(s=>s.x)),ay=Math.min(...states.map(s=>s.y))
            const free=([a,b])=>!states.some(s=>Math.abs(s.x-a)<W+16&&Math.abs(s.y-b)<H+12)
            const [cx,cy]=[[ax,ay],[target.x-272,target.y],[target.x+272,target.y],[ax,ay-142]].find(free)
            anchors.push({name:'*',x:cx,y:cy})
        }
        nodes=anchors.map(original=>({...original,...(turned?project(original):{}),original}))
        const byName=new Map(nodes.map(n=>[n.name,n])),counter=new Map()
        cards=nodes.map((s,i)=>{
            const b=el('button','machine-node stack')
            b.dataset.node=i
            const heading=el('span','row')
            const star=s.name==='*'
            if(s.name===entry)b.classList.add('entry')
            if(star)b.classList.add('any')
            heading.append(icon(star?'GitFork':s.name===entry?'Play':'CircleDot',15),span(star?tr('任意状态','Any state'):s.name,'truncate fill'))
            if(s.name===entry)heading.append(span(tr('入口','Entry'),'machine-entry'))
            const below=el('span','row')
            below.append(span(star?tr('全局过渡','Global transition'):s.clip,'truncate fill'),span(star?'':s.speed+'×','machine-speed'))
            if(!star&&view.mesh&&!view.mesh.clips.some(c=>c.name===s.clip))b.classList.add('missing')
            b.title=star?tr('从任何状态触发过渡','Transition from any state'):s.name+' · '+s.clip
            b.append(heading,below)
            b.onclick=guard(()=>{
                if(star)return view.linking('*')
                if(view.link)return connect(view,s.name)
                view.pick('state',i)
            })
            return b
        })
        wires.replaceChildren()
        edges=transitions.map((edge,i)=>{
            const g=svg('g',{'class':'machine-wire','data-transition':i})
            const link=svg('path',{'class':'curve'}),hit=svg('path',{'class':'hit'})
            const tip=svg('path',{d:'M1 0L-10 -5L-8 0L-10 5Z','class':'tip'})
            const tag=svg('g'),number=svg('text',{y:4,'text-anchor':'middle'})
            number.textContent=i+1
            const tooltip=svg('title');tooltip.textContent=title(edge)
            tag.append(svg('circle',{r:i<99?11:16}),number)
            g.append(tooltip,hit,link,tip,tag)
            g.onclick=()=>view.pick('edge',i)
            wires.append(g)
            const id=JSON.stringify([edge.from,edge.to]),n=counter.get(id)||0
            counter.set(id,n+1)
            return {link,hit,tip,tag,from:byName.get(edge.from),to:byName.get(edge.to),n}
        })
        layer.replaceChildren(wires,...cards)
        layout()
        if(!manual)fit()
    }
    root.onwheel=e=>{
        e.preventDefault()
        const rect=root.getBoundingClientRect()
        zoom(Math.exp(clamp(-e.deltaY,-160,160)*.0017),e.clientX-rect.left,e.clientY-rect.top)
    }
    root.onpointerdown=e=>{
        if(drag||e.button!==0||e.target.closest('.machine-wire'))return
        const card=e.target.closest('.machine-node')
        const n=card?nodes[+card.dataset.node]:null
        if(n&&(n.name==='*'||view.link))return
        drag={id:e.pointerId,ox:e.clientX,oy:e.clientY,startX:n?.x??x,startY:n?.y??y,n}
        const target=card||root
        target.setPointerCapture(e.pointerId)
    }
    root.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return
        const {n,ox,oy,startX,startY}=drag
        const dx=e.clientX-ox,dy=e.clientY-oy
        if(!drag.moved&&Math.hypot(dx,dy)<4)return
        drag.moved=manual=true
        if(!n){x=startX+dx;y=startY+dy;place();return}
        const snap=e.shiftKey?16:1
        const rx=turned?1.24:1,ry=turned ? .52 : 1
        n.x=Math.round((startX+dx/k)/(snap*rx))*snap*rx
        n.y=Math.round((startY+dy/k)/(snap*ry))*snap*ry
        layout()
    }
    root.onpointerup=guard(e=>{
        if(drag?.id!==e.pointerId)return
        const {n,moved}=drag
        drag=null
        if(moved&&n){
            const index=nodes.indexOf(n)
            const pos=turned?{x:Math.round(n.y/.52),y:Math.round(n.x/1.24)}:{x:n.x,y:n.y}
            mutate(view,g=>{
                Object.assign(g.states[index],pos)
                return {kind:'state',index}
            })
        }
    })
    root.onpointercancel=()=>{drag=null;draw()}
    const observer=new ResizeObserver(()=>{if(!manual&&!drag)fit()})
    observer.observe(root)
    return {fit,zoom,draw,dispose:()=>observer.disconnect()}
}
