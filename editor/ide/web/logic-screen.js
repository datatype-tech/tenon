import {tr,el,btn,span,icon,guard,state as S,api,source,base} from './core.js'
import {panel} from './dialogs.js'
import {signals,signalPreview} from './logic-finish.js'
import {surfaceTitle,nodeRef,constantFields,textureFields,hasImage} from './logic-surface.js'
import {savedAsset,valuesFor} from './surface-files.js'
import {compareMaterial} from './surface-compare.js'

/** Present only material signals from the selected operation, without committing edits to the level. */
export function previewButton(host,v){
    const sample=v.review||v.trace
    if(!sample?.outputs?.size)return
    const order=new Map()
    for(const n of v.data.nodes){
        if(n.op!=='surface'&&n.op!=='variant'&&n.op!=='texture')continue
        const key=n.key+'.'+(n.op==='variant'?'material':n.op==='texture'?n.slot:n.field)
        if(sample.outputs.has(key))order.set(key,sample.outputs.get(key))
    }
    if(!order.size)return
    const label=tr('对比材质效果','Compare materials')
    const tick=sample.row?.base.tick??sample.tick
    const button=btn('Columns2',label,guard(()=>preview(S.scene,order,tick)),label,'solid signal-open',14)
    if(!S.scene)button.title=tr('请先打开关卡','Open a level first')
    host.append(button)
}

/** Reuse the baseline across changes to enabled outputs, and coalesce changes during an in-flight render. */
async function preview(view,outputs,tick){
    if(!view)throw Error(tr('请先打开关卡，再返回逻辑图','Open a level, then return to the graph'))
    if(view.text!==source(view.path))throw Error(tr('关卡已更改，请重新打开视口','Level changed. Reopen its viewport'))
    const rows=signals(view,outputs,(n,field)=>{
        const data=valuesFor(view,n)
        return nodeRef(field)?constantFields(data).includes(field):hasImage(data,field)
    })
    const body=el('div','signal-layout fill')
    const center=el('div','signal-body fill stack')
    const stage=el('div','mat-frame world fill')
    const image=el('img')
    image.alt=tr('材质模拟','Simulated materials')
    const status=span('','mat-loader row')
    const info=span('','mat-meta mono')
    stage.append(image,status,info)
    const side=el('aside','signal-side stack')
    const list=el('div','signal-controls fill')
    const title=el('div','row')
    const count=span('','small mono')
    title.append(icon('SlidersHorizontal',14),span(tr('材质通道','Channels'),'fill'),count)
    const note=span(tr('只预览材质变化，关卡数据保持原样。','Material changes only. The level stays unchanged.'),'small muted')
    side.append(title,list,note)
    center.append(stage)
    body.append(center,side)
    let disposed=false,busy=false,pending=false,serial=0,href='',last=''
    const controller=new AbortController()
    const comparison=compareMaterial(null,center,stage,schedule,{
        enabled:true,source:tr('关卡原貌','Original'),result:tr('规则输出','Simulation'),compare:tr('对比原画面','Compare')
    })
    comparison.sync()
    const checks=rows.map(row=>{
        const line=el('label','row')
        const check=el('input')
        check.type='checkbox'
        check.name=row.key
        check.checked=!!row.target
        check.disabled=!row.target
        check.onchange=schedule
        const field=el('div','fill stack')
        const switching=row.field==='material'
        const map=textureFields.get(row.field)
        const label=switching?tr('切换材质','Switch material'):map?tr('贴图 · ','Map · ')+map:surfaceTitle(row.field)
        field.append(span(row.name,'mono truncate'),span(label,'small muted truncate'))
        const setting=switching||map?row.value||tr('原材质','Original'):String(+row.value.toPrecision(5))
        const value=row.target?setting:tr('未加载','Absent')
        line.title=row.key+' · '+row.value
        line.append(check,field,span(value,'mono small truncate'))
        list.append(line)
        return check
    })
    const job={path:view.path,text:view.text,width:960,swatch:true,force:true}
    if(view.camera)job.camera=view.camera
    function clear(){
        if(href.startsWith('blob:'))URL.revokeObjectURL(href)
        href=''
        last=''
    }
    function schedule(){
        serial++
        if(pending||busy||disposed)return
        pending=true
        queueMicrotask(()=>{
            pending=false
            if(!disposed)render()
        })
    }
    async function render(){
        busy=true
        const version=serial
        const current=()=>!disposed&&serial===version
        comparison.hide()
        status.hidden=false
        status.textContent=tr('正在渲染','Rendering')
        status.classList.remove('error')
        const active=rows.filter((_,i)=>checks[i].checked)
        count.textContent=active.length+' / '+rows.length
        try{
            const text=signalPreview(view,active,savedAsset)
            const signal=controller.signal
            if(last!==text){
                const original=text===job.text&&comparison.cached(job)
                const result=original?null:await api('scene',{...job,text},signal)
                if(!current())return
                clear()
                if(!original)href=result.blob?URL.createObjectURL(result.blob):'data:image/png;base64,'+result.image
                image.src=original||href
                await image.decode()
                if(!current())return
                last=text
                info.textContent=(result?.model?.backend||'CPU')+' · '+image.naturalWidth+' × '+image.naturalHeight
            }
            if(comparison.active())await comparison.show(job,signal,current)
            if(!current())return
            image.hidden=false
            status.hidden=true
            image.dataset.sample=String(version)
        }catch(e){
            if(current()){
                status.classList.add('error')
                status.textContent=e.message
                image.hidden=true
            }
        }finally{
            busy=false
            if(!disposed&&!current())render()
        }
    }
    const name=base(view.path)+' · '+tr('第 '+tick+' 帧','Frame '+tick)
    try{
        const ready=panel(name,body,[],'signal-panel')
        schedule()
        await ready
    }finally{
        disposed=true
        controller.abort()
        comparison.clear()
        clear()
    }
}
