import {tr,el,span,btn,icon} from './core.js'
import {frameName} from './frame-reader.js'
import {frameMatch} from './frame-score.js'
import {frameReport} from './frame-report.js'

/** Each generated slot shares the trace index of the following rendered frame. */
export function samples(result){
    const rows=result.review?.frames??[{index:result.inputs.length-1}]
    return rows.map(row=>({index:row.index,slot:row.slot??0,slots:row.slots??0,
        url:'data:image/png;base64,'+(row.image??result.image)}))
}

export {frameName}
export const frameLabel=item=>'#'+(item.index+1)+(item.slot?' G'+item.slot+'/'+item.slots:'')

export function transport(paint,archive){
    const root=el('div','frame-review stack')
    const row=el('div','native-actions row'),frames=el('div','frame-strip scroller')
    const note=span('','small muted frame-caption'),info=span('','mono small frame-position')
    const seek=el('input','frame-seek'),mode=el('select','frame-mode')
    seek.type='range';seek.min=0;seek.step=1
    seek.setAttribute('aria-label',tr('选择采样帧','Select sample'))
    mode.setAttribute('aria-label',tr('帧对比模式','Frame comparison'))
    mode.append(new Option(tr('单帧','Single'),'single'),new Option(tr('与上一张对比','Previous sample'),'previous'),
        new Option(tr('与基准同帧对比','Matching reference'),'reference'))
    let take,slot=0,timer=0,pinned
    const prev=btn('ChevronLeft',tr('上一张','Previous sample'),()=>choose(slot-1))
    const next=btn('ChevronRight',tr('下一张','Next sample'),()=>choose(slot+1))
    const play=btn('Play',tr('播放采样帧','Play samples'),()=>{
        if(timer)return pause()
        timer=setInterval(()=>{
            if(!root.isConnected||document.hidden)return pause()
            choose((slot+1)%take.samples.length,true)
        },400)
        playing()
        if(slot===take.samples.length-1)choose(0,true)
    })
    const save=btn('FileArchive',tr('导出采样帧和时间记录','Export samples and timings'),
        ()=>archive?.(take),tr('序列 ZIP','Frames ZIP'),'solid frame-export',14)
    const baseline=btn('FileArchive',tr('导出当前基准序列','Save reference frames'),
        ()=>archive?.(pinned),tr('基准 ZIP','Reference ZIP'),'solid frame-export-base',14)
    row.append(prev,play,next,seek,info,mode,save,baseline)
    const report=frameReport(index=>{mode.value='reference';choose(index??slot)},pause)
    root.append(frames,row,note,report.root)
    root.hidden=true
    function playing(){
        play.replaceChildren(icon(timer?'Pause':'Play',14))
        play.title=timer?tr('暂停回看','Pause review'):tr('播放采样帧','Play samples')
        play.setAttribute('aria-label',play.title)
        play.setAttribute('aria-pressed',!!timer)
    }
    function pause(){
        if(!timer)return
        clearInterval(timer)
        timer=0
        playing()
    }
    function reveal(){
        const active=frames.children[slot]
        if(!active||root.hidden)return
        const a=active.getBoundingClientRect(),strip=frames.getBoundingClientRect()
        if(a.left<strip.left||a.right>strip.right)frames.scrollLeft+=a.left-strip.left+(a.width-strip.width)/2
    }
    const resize=new ResizeObserver(reveal)
    resize.observe(frames)
    function choose(i,animate=false){
        if(!animate)pause()
        slot=i
        seek.value=slot
        prev.disabled=!slot
        next.disabled=slot===take.samples.length-1
        const item=take.samples[slot],index=item.index
        const position=frameLabel(item)+' / '+take.stats.frames
        seek.setAttribute('aria-valuetext',position)
        const ms=take.stats.times[index]
        info.textContent=item.slot?frameLabel(item):position+(Number.isFinite(ms)?'  ·  '+ms.toFixed(2)+' ms':'')
        const match=frameMatch(item,pinned,report.factor())
        const other=mode.value==='previous'?take.samples[slot-1]:mode.value==='reference'?match:null
        const summary=take.review.interpolation?
            tr('G 表示该编号实渲帧之前的插帧','G precedes the numbered rendered frame'):
            tr('仅实渲帧，不含插帧','Rendered frames only, no generated frames')
        const details=[summary,tr('共 ','')+take.samples.length+tr(' 张',' samples')]
        if(!item.slot)details.push(take.inputs[index].replace('x',' × '))
        if(mode.value==='reference'&&match&&report.factor())details.unshift(tr('实渲基准 ','Rendered reference ')+frameLabel(match))
        if(mode.value==='reference'&&!match)details.unshift(tr('基准缺少同一帧号','No matching reference frame'))
        if(mode.value==='previous'&&!slot)details.unshift(tr('已是第一张','First sample'))
        note.textContent=details.join('   ·   ')
        for(const [n,button] of Array.from(frames.children).entries())button.setAttribute('aria-current',n===slot)
        reveal()
        if(!report.root.hidden)report.picture(item)
        paint(item,other,mode.value==='previous'?take:pinned)
    }
    seek.oninput=()=>choose(seek.valueAsNumber)
    mode.onchange=()=>choose(slot)
    play.classList.add('frame-play')
    playing()
    return {root,pause,close(){pause();resize.disconnect();report.close()},load(value,reference){
        pause()
        report.load(value,reference)
        if(take!==value){
            const match=reference&&take===reference&&pinned===value?frameMatch(take.samples[slot],value):null
            take=value
            root.hidden=!take.review
            save.hidden=!archive||!!take.dispose
            frames.replaceChildren()
            if(!take.review)return
            seek.max=take.samples.length-1
            slot=match?take.samples.indexOf(match):take.samples.length-1
            for(const [i,item] of take.samples.entries()){
                const pic=el('img')
                pic.alt='';pic.draggable=false;pic.src=item.url
                const title=(item.slot?tr('插帧 ','Generated '):tr('实渲帧 ','Rendered '))+frameLabel(item)
                const button=btn('',title,()=>choose(i),item.slot?frameLabel(item):String(item.index+1),'frame-thumb')
                if(item.slot)button.classList.add('generated')
                button.prepend(pic)
                frames.append(button)
            }
            mode.value=reference?'reference':'previous'
        }
        if(reference&&reference!==pinned)mode.value='reference'
        pinned=reference
        baseline.hidden=!archive||!pinned?.review||!!pinned.dispose
        mode.querySelector('[value="reference"]').disabled=!pinned
        if(!pinned&&mode.value==='reference')mode.value='previous'
        if(take.review)choose(slot)
    }}
}
