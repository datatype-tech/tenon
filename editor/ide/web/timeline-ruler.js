import {tr,btn,el,span,icon,guard,clamp} from './core.js'
import {stamp,first,round,spanOf,startOf,instant} from './timeline-format.js'
import {moveKey} from './timeline-keys.js'

const colors={mix:'#90d3f4',music:'#b3a0f7',ambience:'#7bb8d2',effects:'#ffc481',speech:'#6cccc4',camera:'#e9ab72',objects:'#6ab5d3',captions:'#95a6f9',clips:'#65c8a5',
    look:'#cf9ddf',markers:'#e68a77',properties:'#c99bcc',variants:'#e3a36a',face:'#ecae6b'}
function label(kind,row,i,language) {
    if(kind==='camera')return row[6]?tr('切镜','Cut'):tr('机位 ','Camera ')+(i+1)
    if(kind==='clips'||kind==='tracking'||kind==='face')return row[0]
    if(kind==='shake')return row[2]+' Hz'
    if(kind==='captions')return row[language==='en'?2:3]
    if(kind==='variants')return row[1]||tr('原材质','Original material')
    if(kind==='objects')return row[4]?tr('显示','Show'):tr('隐藏','Hide')
    return Array.isArray(row[1])?'RGB':String(row[1])
}
export function ruler(view,host){
    const pad=el('div','cut-rows'),head=el('div','cut-now')
    const pane=el('div','cut-scale')
    let lanes=[],focus,drag,zoom=1
    const pct=t=>100*t/view.data.duration+'%'
    function step(delta){
        const bounds=timestrip.getBoundingClientRect()
        return view.data.duration*delta/bounds.width
    }
    const timestrip=el('div','cut-strip'),rail=el('div','cut-lane cut-ruler')
    function paint(){
        if(!view.data||!host.isConnected)return
        const w=timestrip.clientWidth
        const duration=view.data.duration
        if(!w)return
        let stride=1
        while(w*stride/duration<60)stride*=2
        while(w*stride/duration>160&&stride>.08)stride/=2
        const precision=stride<1?Math.ceil(-Math.log2(stride)):0
        timestrip.replaceChildren()
        for(let n=0;n<duration;n+=stride){
            const tick=span(n.toFixed(precision)+'s','cut-tick')
            tick.style.left=pct(n)
            timestrip.append(tick)
        }
        pad.style.setProperty('--step',w*stride/duration+'px')
    }
    function show(time){
        if(!view.data)return
        head.style.left=pct(time)
        const pos=view.tab.cutPick
        const current=pos?.id+':'+pos?.index
        if(current!==focus){
            focus=current
            for(const row of pad.querySelectorAll('[data-timekey]'))
                row.classList.toggle('chosen',row.dataset.timekey===current)
            for(const line of pad.querySelectorAll('[data-lane]'))
                line.classList.toggle('selected',line.dataset.lane===pos?.id)
        }
    }
    function laneRow(track){
        const row=el('div','cut-lane')
        row.dataset.lane=track.id
        row.style.setProperty('--color',colors[track.kind]||'#76b4de')
        const tag=el('div','cut-tag row'),keys=el('div','cut-strip')
        const pick=btn(track.icon,track.title,()=>view.pick(track,0,true),track.title,'cut-title fill',13)
        const more=btn('Plus',tr('在'+track.title+'添加关键帧','Add keyframe to '+track.title),()=>view.add(track),'','tiny',13)
        tag.append(pick,more)
        const {kind,rows}=track
        let t=0
        rows.forEach((r,i)=>{
            const text=label(kind,r,i,view.tab.cutLang)
            if(kind!=='clips')t=r[first(kind)]
            const length=spanOf(kind,r)
            const mark=el('button',length>0?'cut-span':instant.has(kind)?'cut-dot':'cut-flag')
            mark.title=stamp(t,view.fps)+'  ·  '+text
            mark.setAttribute('aria-label',track.title+' '+(i+1)+' · '+text)
            mark.dataset.index=i;mark.dataset.timekey=track.id+':'+i
            mark.style.left=pct(t)
            if(length>0){
                mark.style.width=pct(length);mark.append(span(text,'truncate'))
            }else if(!instant.has(kind))mark.append(icon('Tag',12),span(text,'truncate'))
            else if(kind==='camera'&&r[6])mark.classList.add('cut')
            mark.onclick=e=>{if(!e.detail)view.pick(track,i,true)}
            keys.append(mark)
            if(kind==='clips')t=round(t+r[1])
        })
        row.append(tag,keys)
        return row
    }
    function draw(){
        drag=null
        lanes=view.lanes
        const name=el('div','cut-tag row')
        name.append(btn('Plus',tr('添加轨道','Add track'),()=>view.newLane(name.firstChild),tr('添加轨道','Add track'),'cut-title',14))
        rail.replaceChildren(name,timestrip)
        pane.replaceChildren(head)
        pad.replaceChildren(rail,...lanes.map(laneRow),pane)
        focus=''
        paint();show(view.time)
    }
    function timeAt(e){
        const dx=e.clientX-timestrip.getBoundingClientRect().left
        return view.quantize(step(dx),e.shiftKey)
    }
    function move(e){
        if(!drag||e.pointerId!==drag.id)return
        const {target,lane,index,origin,x}=drag
        if(!target)return view.seek(timeAt(e),true)
        if(!drag.moved&&Math.abs(e.clientX-x)<4)return
        drag.moved=true
        const latest=view.data.duration-(lane.kind==='clips'?0:spanOf(lane.kind,lane.rows[index]))
        drag.time=Math.min(latest,view.quantize(origin+step(e.clientX-x),e.shiftKey))
        target.style.left=pct(drag.time)
        target.classList.add('moving')
        show(drag.time);view.indicate(drag.time)
    }
    pad.onpointerdown=e=>{
        if(e.button||drag||!e.target.closest('.cut-strip'))return
        e.preventDefault();view.pause()
        host.focus({preventScroll:true})
        const target=e.target.closest('[data-timekey]')
        drag={target,id:e.pointerId,x:e.clientX,from:view.source}
        if(target){
            const lane=lanes.find(l=>l.id===target.closest('[data-lane]').dataset.lane)
            const index=+target.dataset.index
            Object.assign(drag,{lane,index,origin:startOf(lane,index)})
        }else view.seek(timeAt(e),true)
        pad.setPointerCapture(e.pointerId)
    }
    pad.onpointermove=move
    pad.onpointerup=guard(e=>{
        if(drag?.id!==e.pointerId)return
        const {from,target,lane,index,moved,time}=drag
        drag=null
        if(from!==view.source||!view.data)return
        if(!target)return view.seek(timeAt(e))
        if(!moved)return view.pick(lane,index,true)
        try{view.apply(g=>moveKey(g,view.find(g,lane.id),index,time))}
        finally{draw();view.indicate(view.time)}
    })
    pad.onpointercancel=()=>{drag=null;if(view.data){draw();view.indicate(view.time)}}
    host.tabIndex=0;host.setAttribute('aria-label',tr('过场轨道','Cinematic tracks'))
    host.append(pad)
    const observer=new ResizeObserver(paint)
    observer.observe(timestrip)
    function scale(by){
        const before=head.getBoundingClientRect().left
        zoom=by?clamp(zoom*by,1,32):1
        pad.style.width=zoom*100+'%'
        host.scrollLeft+=head.getBoundingClientRect().left-before
        paint()
    }
    return {draw,show,scale,dispose:()=>observer.disconnect()}
}
