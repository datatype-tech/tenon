import {tr,el,btn,span,clamp,guard} from './core.js'
import {duration,colors,scheduled,actions} from './fx-data.js'
import {rounded} from './rig-data.js'
import {shiftKey} from './fx-keys.js'

/** Draw one strip per emitter. All keys on a strip share a single hit target. */
export function tracks(v){
    const box=el('div','fx-tracks scroller')
    let cached,rows=[],drag
    function draw(row){
        const {canvas,index:i,e}=row
        const w=canvas.clientWidth,h=canvas.clientHeight
        if(!w||!h)return
        const ratio=Math.min(2,devicePixelRatio)
        if(canvas.width!==Math.round(w*ratio))canvas.width=Math.round(w*ratio)
        if(canvas.height!==Math.round(h*ratio))canvas.height=Math.round(h*ratio)
        const ctx=canvas.getContext('2d')
        ctx.setTransform(ratio,0,0,ratio,0,0)
        ctx.clearRect(0,0,w,h)
        const scale=w/duration(v.data)
        const color=colors[i%colors.length]
        const start=e.start??0,end=e.end??duration(v.data)
        ctx.globalAlpha=e.enabled===false ? .3 : 1
        ctx.fillStyle=color+(scheduled(e)?'36':'16')
        ctx.fillRect(start*scale,4,(end-start)*scale,h-8)
        ctx.fillStyle=color
        if(scheduled(e))ctx.fillRect(start*scale,4,2,h-8)
        else {
            ctx.font='11px sans-serif'
            ctx.fillText((e.source?e.source+'  ·  ':'')+actions[e.trigger],7,h/2+4)
        }
        for(const [index,key] of (e.keys||[]).entries()){
            const t=drag?.row===row&&drag.k===index?drag.time:start+key.time
            const x=clamp(t*scale,5,w-5)
            ctx.save()
            ctx.translate(x,h/2);ctx.rotate(Math.PI/4)
            ctx.fillStyle=i===v.selected&&Math.abs(v.time-t)<.00001?'#fff':color
            ctx.fillRect(-3,-3,6,6)
            ctx.restore()
        }
        ctx.globalAlpha=1
    }
    const inTime=(n,ev)=>rounded(clamp((ev.clientX-n.getBoundingClientRect().left)/n.clientWidth,0,1)*duration(v.data))
    function attach(row){
        const {canvas,e,index}=row
        canvas.onpointerdown=ev=>{
            if(ev.button!==0||drag)return
            canvas.setPointerCapture(ev.pointerId)
            const t=inTime(canvas,ev)
            const start=e.start??0
            const k=e.keys?.findIndex(key=>Math.abs(start+key.time-t)*canvas.clientWidth/duration(v.data)<=7)??-1
            const time=k<0?t:e.keys[k].time+start
            drag={id:ev.pointerId,k,row,time,x:ev.clientX}
            v.select(index)
            v.seek(time)
        }
        canvas.onpointermove=ev=>{
            if(!drag||ev.pointerId!==drag.id||drag.row!==row)return
            if(drag.k===0||drag.k>0&&!v.tab.editable)return
            if(!drag.moved&&Math.abs(ev.clientX-drag.x)<3)return
            drag.moved=true
            const t=inTime(canvas,ev)
            drag.time=t
            if(drag.k>0){
                const temp=structuredClone(e)
                shiftKey(temp,drag.k,t,v.data)
                drag.time=(temp.start??0)+temp.keys[drag.k].time
                draw(row)
            }
            v.seek(drag.time,true)
        }
        canvas.onpointerup=guard(ev=>{
            if(drag?.id!==ev.pointerId||drag.row!==row)return
            const {k,time,moved}=drag
            drag=null
            if(k>0&&moved)v.change((next,d)=>{shiftKey(next,k,time,d)})
            v.seek(time)
        })
        canvas.onpointercancel=()=>{drag=null;draw(row);v.seek(v.time)}
    }
    const observer=new ResizeObserver(()=>{for(const row of rows)draw(row)})
    observer.observe(box)
    function build(){
        const last=box.scrollTop
        rows=[];drag=null;cached=v.data
        box.replaceChildren()
        for(const [i,e] of v.data.emitters.entries()){
            const node=el('div','fx-track')
            const label=btn(e.enabled===false?'EyeOff':'CircleDot',tr('选择发射器 ','Select emitter ')+e.name,()=>v.select(i),e.name,'fx-label',13)
            label.style.setProperty('--tint',colors[i%colors.length])
            const lane=el('div','fx-lane')
            const canvas=el('canvas')
            canvas.setAttribute('aria-label',e.name+tr(' 发射轨道',' emission track'))
            lane.append(canvas,el('div','fx-needle'))
            node.append(label,lane)
            box.append(node)
            const row={canvas,node,index:i,e}
            attach(row);rows.push(row)
        }
        if(!rows.length)box.append(btn('Plus',tr('添加第一个发射器','Add the first emitter'),v.add,tr('添加第一个发射器','Add the first emitter'),'solid'))
        box.scrollTop=last
    }
    function display(force=false){
        if(cached!==v.data){build();force=true}
        box.style.setProperty('--at',100*v.time/duration(v.data)+'%')
        if(force)for(const row of rows){
            row.node.classList.toggle('current',row.index===v.selected)
            draw(row)
        }
    }
    return {box,display,close:()=>observer.disconnect()}
}
