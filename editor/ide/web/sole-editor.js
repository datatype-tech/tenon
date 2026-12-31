import {tr,span,el,btn,guard} from './core.js'
import {choice,field} from './rig-input.js'
import {coordinate,maxProbes} from './sole-data.js'

const w=272,h=206
const cm=value=>Math.round(value*10000)/100
const title=i=>tr('点 ','Probe ')+(i+1)

/** Keep the same scale on both axes. A drag freezes the projection until release. */
function project(points){
    const xs=points.map(p=>p[0]),zs=points.map(p=>p[1])
    const x=Math.max(.05,...xs.map(Math.abs)),top=Math.max(0,...zs),bottom=Math.min(0,...zs)
    const k=Math.min((w-52)/(x*2),(h-40)/Math.max(.12,top-bottom))
    const cy=h/2+(top+bottom)*k/2
    return {k,cy,screen:([u,v])=>[w/2+u*k,cy-v*k],local:(a,b)=>[coordinate((a-w/2)/k),coordinate((cy-b)/k)]}
}

function paint(ctx,points,selected,view){
    const {k,cy,screen}=view
    ctx.setTransform(3,0,0,3,0,0)
    ctx.fillStyle='#14191f'
    ctx.fillRect(0,0,w,h)
    const unit=k>260 ? .05 : .1
    ctx.fillStyle='#333e4a'
    for(let i=-12;i<=12;i++)for(let j=-12;j<=12;j++)ctx.fillRect(w/2+i*k*unit,cy+j*k*unit,1.5,1.5)
    ctx.strokeStyle='#415263'
    ctx.beginPath()
    ctx.moveTo(w/2,0);ctx.lineTo(w/2,h);ctx.moveTo(0,cy);ctx.lineTo(w,cy)
    ctx.stroke()
    ctx.textAlign='left'
    ctx.font='11px monospace'
    ctx.fillStyle='#8fa3b5'
    ctx.fillText('+Z',10,16)
    ctx.fillText((unit*100)+' cm',10,h-10)
    ctx.fillText('+X',w-24,Math.min(h-10,Math.max(14,cy-6)))
    ctx.fillStyle='#6ee7cb1c'
    ctx.strokeStyle='#74d6bf'
    ctx.lineWidth=1.5
    ctx.beginPath()
    for(const point of points)ctx.lineTo(...screen(point))
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(w/2,cy,3,0,Math.PI*2)
    ctx.fillStyle='#e7e9eb'
    ctx.fill()
    for(const [i,p] of points.entries()){
        const [x,z]=screen(p)
        ctx.beginPath()
        ctx.arc(x,z,i===selected?6:4,0,Math.PI*2)
        ctx.fillStyle=i===selected?'#ffad78':'#91ecda'
        ctx.fill()
        ctx.strokeStyle='#14212b'
        ctx.stroke()
        ctx.textAlign=x<w/2?'right':'left'
        ctx.fillText(i+1,x+(x<w/2?-11:11),z+4)
    }
}

/** Match inspector for editing physical ray locations. One pointer drag creates one undo record. */
export function outlineEditor(v,box,source){
    const plot=el('canvas','sole-map')
    plot.width=w*3;plot.height=h*3
    plot.setAttribute('role','img')
    plot.setAttribute('aria-label',tr('鞋底俯视图，可拖动下方选点的坐标','Sole top view. Edit probes by dragging or entering coordinates below.'))
    const ctx=plot.getContext('2d'),view=project(source)
    const points=structuredClone(source),values=el('div','row rig-axes')
    let index=Math.min(v.probe??0,source.length-1),pointer=null
    const show=()=>paint(ctx,points,index,view)
    const store=(next,selected=index)=>{
        v.probe=selected
        v.edit(data=>{data.plant.sole.points=next})
    }
    box.append(plot)
    const chooser=choice(box,tr('采样点','Probe'),source.map((_,i)=>[i,title(i)]),index,id=>select(Number(id)))
    const inputs=['X','Z'].map((axis,j)=>field(values,axis+' cm',cm(source[index][j]),n=>{
        const next=structuredClone(source)
        next[index][j]=coordinate(n/100)
        store(next)
    },[-50,50,'any']))
    function select(i){
        index=v.probe=i
        chooser.value=i
        inputs.forEach((field,j)=>{field.value=cm(points[i][j])})
        show()
    }
    const actions=el('div','row')
    const add=btn('Plus',tr('在当前点后插入','Insert after selected probe'),()=>{
        const next=structuredClone(source)
        const right=source[(index+1)%source.length]
        const mid=next[index].map((value,k)=>coordinate((value+right[k])/2))
        next.splice(index+1,0,mid)
        store(next,index+1)
    },tr('插入点','Insert'),'fill solid',14)
    const remove=btn('X',tr('移除当前点','Remove selected probe'),()=>{
        store(source.filter((_,i)=>i!==index),Math.min(index,source.length-2))
    },tr('移除点','Remove'),'fill solid',14)
    add.disabled=points.length>=maxProbes
    remove.disabled=points.length<=3
    actions.append(add,remove)
    box.append(values,actions,span(tr('白点为脚踝。拖动轮廓点，或输入 X 右向和 Z 前向距离。',
        'The white dot is the ankle. Drag a point or enter X (right) and Z (forward).'),'small muted'))
    function at(e){
        const r=plot.getBoundingClientRect()
        return [(e.clientX-r.left)*w/r.width,(e.clientY-r.top)*h/r.height]
    }
    plot.onpointerdown=e=>{
        if(pointer!==null||e.button!==0)return
        const [x,z]=at(e)
        let best=-1,distance=18
        points.forEach((p,i)=>{
            const [a,b]=view.screen(p)
            const d=Math.hypot(a-x,b-z)
            if(d<distance){best=i;distance=d}
        })
        if(best<0)return
        v.pause(false)
        plot.setPointerCapture(e.pointerId)
        pointer=e.pointerId
        select(best)
    }
    plot.onpointermove=e=>{
        if(pointer!==e.pointerId)return
        points[index]=view.local(...at(e))
        select(index)
    }
    const cancel=()=>{
        points[index]=[...source[index]]
        pointer=null
        select(index)
    }
    plot.onpointercancel=plot.onlostpointercapture=e=>{if(pointer===e.pointerId)cancel()}
    plot.onpointerup=e=>{
        if(pointer!==e.pointerId)return
        pointer=null
        guard(()=>{
            if(!plot.isConnected)return
            try{store(points)}catch(error){cancel();throw error}
        })()
    }
    select(index)
}
