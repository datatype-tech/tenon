import {clamp,guard} from './core.js'
import {round,sections} from './timeline-format.js'
import {write} from './timeline-sample.js'
import {curvesOf} from './timeline-plot.js'
import {insert} from './timeline-keys.js'

/** Keep the vertical extent fixed during a drag. Stage one cloned key until
 * release so preview jobs and undo history see a single, validated change. */
export function wire(plot,view,api){
    let drag
    const seconds=(e,s)=>view.quantize((e.clientX-s.rect.left-s.box.left)/s.width*view.data.duration,e.shiftKey)
    function start(e){
        if(e.button||!e.isPrimary||drag)return
        const graph=api.get()
        if(!graph?.box)return
        e.preventDefault()
        view.pause()
        plot.parentElement.focus({preventScroll:true})
        const mark=e.target.closest('[data-curve-key]'),handle=e.target.closest('[data-control]')
        const {lane,channel,axis,range,box,active}=graph
        const index=handle?active:mark?+mark.dataset.curveKey:-1
        const row=lane.rows[index],working=structuredClone(row)
        const temp={...lane,rows:lane.rows.slice()}
        if(working)temp.rows[index]=working
        drag={id:e.pointerId,index,row,working,temp,lane,channel,axis,range,box,control:handle?+handle.dataset.control:-1,
            x:e.clientX,y:e.clientY,rect:plot.getBoundingClientRect(),width:box.right-box.left,source:view.source}
        plot.setPointerCapture(e.pointerId)
        if(!row)view.seek(seconds(e,drag),true)
    }
    function move(e){
        if(!drag||drag.id!==e.pointerId)return
        if(drag.source!==view.source)return cancel()
        const {working,row,index,lane,temp,channel,axis,box,width,control}=drag
        if(!row)return view.seek(seconds(e,drag),true)
        const dx=e.clientX-drag.x,dy=drag.y-e.clientY
        if(!drag.moved&&Math.max(Math.abs(dx),Math.abs(dy))<3)return
        drag.moved=true
        const dt=dx*view.data.duration/width
        const dv=dy*(box.max-box.min)/(box.bottom-box.top)
        if(control>=0){
            const original=api.get().sets[axis],k=control*2
            const a=original[index-1],b=original[index]
            working[3][k]=round(clamp(row[3][k]+dt/(b.t-a.t),0,1))
            if(a.v!==b.v)working[3][k+1]=round(clamp(row[3][k+1]+dv/(b.v-a.v),0,1))
        }else{
            if(index||!sections.has(lane.kind)){
                const lo=index?lane.rows[index-1][0]+1e-7:0
                const hi=lane.rows[index+1]?lane.rows[index+1][0]-1e-7:view.data.duration
                if(hi>=lo)working[0]=e.altKey||Math.abs(dx)<2?row[0]:round(clamp(view.quantize(row[0]+dt,e.shiftKey),lo,hi))
            }
            const initial=channel.axes?row[channel.slot][axis]:row[channel.slot]??0
            write(working,channel,axis,initial+(e.ctrlKey||e.metaKey?0:dv))
        }
        api.preview(curvesOf(temp,channel),index,working,control)
    }
    function finish(e){
        if(drag?.id!==e.pointerId)return
        const session=drag,{source,index,row,lane,working,moved}=session
        drag=null
        if(!view.data||view.source!==source)return
        if(!row)return view.seek(seconds(e,session))
        if(!moved)return view.pick(lane,index,false)
        try{
            if(JSON.stringify(row)===JSON.stringify(working))view.pick(lane,index,false)
            else view.apply(g=>insert(g,view.find(g,lane.id),working,index))
        }finally{api.refresh()}
    }
    function cancel(){
        if(!drag)return
        const {id}=drag
        drag=null
        if(plot.hasPointerCapture(id))plot.releasePointerCapture(id)
        api.refresh()
    }
    plot.onpointerdown=start
    plot.onpointermove=move
    plot.onpointerup=guard(finish)
    plot.onpointercancel=plot.onlostpointercapture=cancel
    const key=e=>{
        if(e.key==='Escape'&&drag){e.preventDefault();e.stopImmediatePropagation();cancel()}
    }
    window.addEventListener('keydown',key,true)
    window.addEventListener('blur',cancel)
    return {cancel,dispose(){
        window.removeEventListener('keydown',key,true)
        window.removeEventListener('blur',cancel)
    }}
}
