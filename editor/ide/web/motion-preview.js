/** Each step asks Tenon's Machine for the state AND the final skinned mesh.
 * The log is portable between the native editor and the browser sandbox. */
import {tr,btn,el,span,input,api,icon,guard,timeout,blob,stem} from './core.js'

export function simulation(view,host){
    const graph=view.graph
    let last
    const image=el('img'),state=span(tr('入口','Entry'),'bright'),details=span('','muted small')
    const stage=el('div','pose-frame'),frame=el('div','pose-data stack')
    const signals=el('div','machine-signals row'),bar=el('div','row')
    const text=el('div','pose-message small')
    stage.append(image);image.alt=tr('光追姿势','Ray-traced pose');image.hidden=true
    const params=new Map(),buttons=new Map(),events=new Set()
    const signalNames=new Map()
    for(const track of [graph,...(graph.layers||[]).map(l=>l.graph)]){
        for(const e of track.transitions)if(e.test!=='always')signalNames.set(e.input,e.test==='event')
    }
    for(const item of graph.layers||[])if(item.input)signalNames.set(item.input,false)
    let active=false,processing=false,closed=false,steps=[],uri,run=0
    const origin=view.model
    function setPlaying(value) {
        active=value
        play.replaceChildren(icon(value?'Pause':'Play',15))
        play.title=value?tr('暂停模拟','Pause simulation'):tr('播放模拟','Play simulation')
        play.setAttribute('aria-label',play.title)
    }
    function update(){
        step.disabled=previous.disabled=reset.disabled=processing||active
        previous.disabled||=!steps.length
        for(const [name,control] of buttons)control.setAttribute('aria-pressed',events.has(name))
    }
    function push(){
        const values={}
        for(const [name,field] of params){
            if(!field.reportValidity())throw Error(tr('请补全参数','Complete the parameters'))
            Object.defineProperty(values,name,{value:+field.value,enumerable:true})
        }
        const entry={dt:+delta.value}
        if(params.size)entry.set=values
        if(events.size){entry.fire=[...events];events.clear()}
        return [...steps,entry]
    }
    const encode=log=>JSON.stringify({graph,steps:log})
    function track(){
        if(!last||closed)return
        const layer=view.tab.motionLayer,result=last
        const m=layer>=0?result.motion?.layers?.[layer]:result.motion
        if(!m)throw Error(tr('未读取到状态信息','No state data returned'))
        delete state.dataset.amount
        state.textContent=m.state===m.clip?m.state:m.state+'  ·  '+m.clip
        state.dataset.state=m.state
        state.dataset.weight=m.weight
        details.textContent=m.elapsed.toFixed(2)+tr(' s · 混合 ',' s · Blend ')+Math.round(m.weight*100)+tr('% · 进度 ','% · Progress ')+Math.round(m.progress*100)+'%'
        if(layer>=0){
            state.dataset.amount=m.amount
            details.textContent+=tr(' · 权重 ',' · Weight ')+Math.round(m.amount*100)+'%'
        }
        view.mark(m)
        const cause=m.transition<0?'':tr('  ·  命中过渡 ','  ·  Transition ')+(m.transition+1)
        text.textContent=tr('第 '+result.motion.steps+' 步','Step '+result.motion.steps)+cause+'  ·  '+(result.model.backend==='cpu'?'CPU':result.model.backend)
    }
    async function render(next) {
        if(processing||closed)return
        processing=true
        text.textContent=tr('光追采样…','Ray tracing…');text.classList.remove('error');update()
        try{
            const log=next()
            if(log.length>1024)throw Error(tr('已达 1024 步。导出记录或重置后继续。','1,024 steps reached. Export the log or reset to continue.'))
            const result=await api('model',{path:origin,width:320,shape:'square',motion:encode(log)})
            if(closed)return
            last=result
            track()
            steps=log
            if(uri)URL.revokeObjectURL(uri)
            uri=result.blob&&URL.createObjectURL(result.blob)
            image.src=uri||'data:image/png;base64,'+result.image
            image.hidden=false
            download.disabled=false
        }catch(e){
            if(!closed){
                setPlaying(false);text.textContent=e.message;text.classList.add('error')
            }
        }finally{
            processing=false
            if(!closed){
                update()
                /** A trigger pressed during a slow frame advances once that frame is ready. */
                if(events.size&&!active&&!text.classList.contains('error'))await render(push)
            }
        }
    }
    async function toggle(){
        const id=++run
        setPlaying(!active);update()
        if(!active)return
        while(active&&!closed&&id===run){
            const start=performance.now()
            if(!processing&&!document.hidden)await render(push)
            await timeout(Math.max(30,+delta.value*1000-performance.now()+start))
        }
    }
    const play=btn('Play',tr('播放模拟','Play simulation'),toggle),step=btn('StepForward',tr('推进一步','Advance one step'),()=>render(push))
    const reset=btn('RotateCcw',tr('从入口重新开始','Restart from entry'),()=>{
        events.clear()
        for(const field of params.values())field.value=0
        return render(()=>[])
    })
    const previous=btn('Undo2',tr('回到上一步','Previous step'),()=>{
        events.clear()
        const prev=steps.slice(0,-1)
        for(const [key,field] of params)field.value=prev.at(-1)?.set?.[key]??0
        return render(()=>prev)
    })
    const download=btn('Download',tr('下载输入记录','Download input log'),()=>blob(encode(steps),stem(view.tab.path)+'.pose.json','application/json'))
    download.disabled=true
    const delta=el('select')
    delta.setAttribute('aria-label',tr('每步时间','Step duration'))
    for(const amount of [.016666666666666666,.05,.09,.1,.25,.5,1]){
        delta.add(new Option(amount<.02?'1/60 s':amount+' s',amount))
    }
    delta.value=.1
    bar.append(play,previous,step,reset,delta,download)
    for(const [name,event] of signalNames){
        if(event){
            const b=btn('Zap',tr('触发 ','Trigger ')+name,async()=>{
                if(events.has(name))events.delete(name)
                else events.add(name)
                update()
                if(!active&&!processing)await render(push)
            },name,'solid',14)
            buttons.set(name,b);signals.append(b)
        }else{
            const label=el('label','row')
            const control=input(name,0,'number')
            control.step='any';control.required=true;control.dataset.signal=name
            label.append(span(name,'truncate'),control)
            params.set(name,control);signals.append(label)
        }
    }
    const title=el('div','row')
    title.append(state,span('','fill'),btn('X',tr('退出模拟','Exit simulation'),view.test,'','tiny',14))
    frame.append(title,details,bar,signals,text)
    host.replaceChildren(stage,frame)
    guard(render)(()=>[])
    const close=()=>{closed=true;active=false;if(uri)URL.revokeObjectURL(uri)}
    close.track=track
    return close
}
