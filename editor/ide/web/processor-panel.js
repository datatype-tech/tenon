import {tr,$,btn,el,span} from './core.js'
import {panel} from './dialogs.js'
import {types,processorRow,checkProcessors} from './processor-types.js'
import {choice,drawRack,parameters,removeNode} from './processor-rack.js'
import {buses} from './timeline-format.js'
import {monitor} from './processor-monitor.js'

const presets={
    clear:[tr('原声','Dry'),[]],
    voice:[tr('对白清晰','Clear speech'),[['highpass',0,88,.707],['peak',1,2900,1.1,2.2],
        ['compressor',2,-18,3.5,7,105],['ceiling',3,-1]]],
    hall:[tr('开阔空间','Open space'),[['lowpass',0,5500,.65],['delay',1,128,.42,.66],
        ['width',2,1.65],['blend',0,3,.38],['ceiling',4,-1.5]]],
    parallel:[tr('并行压缩','Parallel compression'),[['compressor',0,-26,6,2,110],['gain',1,7],['blend',0,2,.4],['ceiling',3,-1]]]
}

/** Edit a bounded processing graph without mutating the playing film or its source audio. */
export async function editProcessors(view){
    if(!view.data||!view.tab.editable)return
    view.pause()
    const source=view.source
    const graphs=new Map(structuredClone(view.data.inserts??[]))
    graphs.set('master',structuredClone(view.data.processors??[]))
    const entries=()=>[...graphs].filter(([key,items])=>key!=='master'&&items.length)
    const snapshot=()=>JSON.stringify([graphs.get('master'),entries()])
    const initial=snapshot()
    const targets=el('div','processor-buses')
    targets.setAttribute('role','group')
    targets.setAttribute('aria-label',tr('处理总线','Insert bus'))
    const labels={master:tr('主输出','Master')}
    let active,rows,index,audition
    for(const [key,[title]] of Object.entries(buses)){
        labels[key]??=title
        const button=btn('',labels[key],()=>activate(key),labels[key],'solid')
        button.dataset.bus=key
        button.append(span('','processor-size'))
        targets.append(button)
    }
    const body=el('div','processor-body'),bar=el('div','processor-bar row')
    const left=el('section','processor-rail'),right=el('section','processor-detail')
    const rack=el('div','processor-rack scroller')
    const info=span('','processor-info'),settings=el('div','processor-settings')
    info.setAttribute('role','status')
    const sum=span('','muted')
    bar.append(span(tr('预设','Preset'),'muted'))
    for(const [key,[name,value]] of Object.entries(presets)){
        const preset=btn('',tr('预设 · ','Preset · ')+name,()=>{
            rows.splice(0,rows.length,...structuredClone(value))
            select(rows.findIndex(r=>r[0]==='compressor'||r[0]==='delay'))
        },name,'solid')
        preset.dataset.insert=key
        bar.append(preset)
    }
    bar.append(span('','fill'),sum)
    const options=Object.entries(types).map(([op,[text]])=>[op,text])
    const kind=choice(tr('处理节点类型','Processor type'),options,'peak',()=>{})
    const add=btn('Plus',tr('添加处理节点','Add processor'),()=>{
        if(active==='master'&&kind.value==='duck')return
        rows.push(processorRow(kind.value,rows.length,active))
        select(rows.length-1)
    },tr('添加','Add'),'solid')
    const top=el('div','row processor-top')
    top.append(kind,add)
    left.append(top,rack)
    body.append(targets,bar,left,right,info)
    const done=panel(tr('音轨与主输出处理','Bus and master effects'),body,[['',tr('取消','Cancel')],['apply',tr('应用处理','Apply effects'),'primary','Check']],'processor-dialog')
    const apply=$('modal').querySelector('[data-answer=apply]')
    /** Solo the bus before master automation. The master always monitors the unsaved bus edits. */
    function activate(key){
        if(active===key)return
        audition?.close()
        active=key
        const duck=kind.querySelector('option[value=duck]')
        duck.disabled=duck.hidden=key==='master'
        if(duck.disabled&&kind.value==='duck')kind.value='compressor'
        if(!graphs.has(key))graphs.set(key,[])
        rows=graphs.get(key)
        const input=key==='master'?{...view.data,inserts:entries()}:view.data
        audition=monitor({tab:view.tab,time:view.time,data:input,bus:key},labels[key],key==='master')
        right.replaceChildren(audition.root,settings)
        select(rows.length-1)
    }
    function update(links=false){
        sum.textContent=rows.length+tr(' / 16 节点',' / 16 nodes')
        add.disabled=rows.length>=16
        if(links)drawRack(rack,rows,index,select)
        try{
            checkProcessors(rows,active)
            apply.disabled=false
            audition.update(rows)
            info.classList.remove('bad')
            info.textContent=active==='master'?
                tr('主输出汇总四条音轨。试听包含当前窗口中尚未应用的音轨处理。','The master preview includes unsaved edits on all four buses.'):
                rows.some(row=>row[0]==='duck')?
                tr('侧链使用另一轨处理前的电平。试听仅播放当前轨。','The key follows another bus before inserts. Only this bus is audible.'):
                tr('单独试听所选音轨。处理后的信号送往主输出。','Listen to the selected bus in isolation. Its output feeds the master.')
        }catch(error){
            apply.disabled=true
            audition.update(null)
            info.classList.add('bad')
            info.textContent=error.message
        }
        for(const b of targets.children){
            const key=b.dataset.bus,count=graphs.get(key)?.length??0
            b.setAttribute('aria-pressed',active===key)
            b.disabled=apply.disabled&&active!==key
            b.lastChild.textContent=count||'–'
        }
    }
    function select(i){
        index=i<0?rows.length-1:i
        parameters(settings,rows,index,update,()=>{
            removeNode(rows,index)
            select(Math.min(index,rows.length-1))
        },active)
        update(true)
        const selected=rack.querySelector('[aria-pressed=true]')
        if(selected){
            const y=selected.offsetTop
            if(y<rack.scrollTop)rack.scrollTop=y
            else if(y+56>rack.scrollTop+rack.clientHeight)rack.scrollTop=y+56-rack.clientHeight
        }
    }
    activate('master')
    const choiceKey=await done
    audition.close()
    if(choiceKey!=='apply'||apply.disabled)return
    if(source!==view.source)throw Error(tr('时间轴已更改，请重新打开音轨处理','Timeline changed. Reopen bus effects.'))
    if(snapshot()===initial)return
    view.apply(data=>{
        const master=graphs.get('master'),lanes=entries()
        if(master.length)data.processors=master
        else delete data.processors
        if(lanes.length)data.inserts=lanes
        else delete data.inserts
    })
}
