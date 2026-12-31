import {tr,el,span,btn,bytes,act,state as S,base} from './core.js'

/** Single-instance estimates. Never change the project or its shared pool during inspection. */
export function tvgControls(tab,book,refresh){
    const root=el('div','tvg-controls scroller')
    const form=el('div','tvg-form'),readout=el('div','tvg-readout')
    const status=span('','tvg-info small'),details=span('','tvg-picked small')
    const progress=el('div','tvg-progress row'),inputs={}
    const config={cache_kib:Math.max(8192,Math.ceil(book.root.bytes/1024)),gpu_kib:98304,error_px:.75,load_pages:16}
    const before=tab.pageConfig
    const legend=el('h3','',tr('单模型预算','Model budget'))
    const hint=span(tr('从根页开始模拟，实际场景会在多个实例之间分配预算。',
        'Simulated from the root. A level shares the budget between instances.'),'tvg-hint small')
    let steps=null,last=null,valid=true
    const place=btn('Box',tr('用当前设置添加到关卡草稿','Place in the level draft with these settings'),
        ()=>act.addModel(tab.path,undefined,undefined,undefined,{...config}),
        tr('放置到场景','Place in scene'),'primary tvg-place',14)
    const start=btn('RefreshCw',tr('模拟尚未读取子页','Start at the root'),()=>{steps=0;refresh()},
        tr('根页','Root'),'solid tvg-root',14)
    const step=btn('Play',tr('按每帧额度再读一批','Read one frame’s allowance'),()=>{steps=(steps??0)+1;refresh()},
        tr('下一帧','Step'),'solid tvg-next',14)
    const all=btn('Scan',tr('加载预算内所需的全部页','Resolve all pages within budget'),()=>{steps=null;refresh()},
        tr('完成','Resolve'),'solid tvg-resolve',14)
    progress.append(start,step,all)
    function update(){
        valid=Object.values(inputs).every(f=>f.value!==''&&f.validity.valid)
        if(!valid){
            place.disabled=step.disabled=start.disabled=all.disabled=true
            status.textContent=tr('请输入范围内的数值','Enter a value within the allowed range')
            return
        }
        for(const [key,input] of Object.entries(inputs))config[key]=input.valueAsNumber
        slider.value=config.error_px
        tab.pageConfig={...config}
        refresh()
    }
    function field(label,key,min,max,increment=1){
        const box=el('label'),value=inputs[key]=el('input','mono tvg-'+key)
        value.type='number'
        value.min=min;value.max=max;value.step=increment
        value.value=before?.[key]??config[key]
        value.title=min+' … '+max
        value.oninput=update
        box.append(span(label,'small'),value)
        form.append(box)
    }
    field(tr('屏幕误差 · px','Screen error · px'),'error_px',0,64,.01)
    const slider=el('input','tvg-slider')
    slider.type='range';slider.min=0;slider.max=64;slider.step=.25
    slider.setAttribute('aria-label',tr('目标屏幕误差','Target screen error'))
    slider.oninput=()=>{inputs.error_px.value=slider.value;update()}
    form.append(slider)
    field(tr('解码 · KiB','Decoded · KiB'),'cache_kib',1,524288)
    field(tr('显存 · KiB','GPU · KiB'),'gpu_kib',6,98304)
    field(tr('每帧加载','Pages per frame'),'load_pages',1,65535)
    const minimum=span(tr('根页占用 ','Root costs ')+bytes(book.root.bytes)+' · GPU '+book.root.slots*6+' KiB','tvg-hint small')
    const counts=el('div','tvg-counts')
    const metrics={}
    function row(label,key){
        const node=metrics[key]=span('—','mono')
        counts.append(span(label,'muted'),node)
    }
    row(tr('绘制页','Drawn pages'),'selected')
    row(tr('已读页','Pages read'),'pages')
    row(tr('页数据','Page bytes'),'encoded')
    metrics.encoded.title=tr('另有文件头和目录 · ','Additional header and directory · ')+bytes(book.header)
    row(tr('解码缓存','Decoded'),'cache')
    row(tr('顶点额度','Vertex budget'),'gpu')
    const target=S.scene?.path
    const note=span(target?base(target):tr('请先打开关卡','Open a level first'),'small muted truncate')
    if(target)note.title=target
    const footer=el('div','tvg-footer row')
    footer.append(note,el('div','fill'),place)
    status.setAttribute('role','status')
    readout.append(counts,status,details)
    root.append(legend,hint,form,minimum,progress,readout,footer)
    function report(plan,node){
        if(!valid)return
        start.disabled=!plan||steps===0
        step.disabled=!plan||!plan.pending
        all.disabled=!plan||steps===null
        place.disabled=!plan||!target||!act.paged(tab)
        counts.hidden=details.hidden=!plan
        if(!plan){status.textContent='';last=null;return}
        const {pages,slots,encoded,resident,gpu,cache,pending}=plan
        metrics.selected.textContent=plan.selection.length+' / '+((book.nodes.length+1)/2)
        metrics.pages.textContent=pages+' / '+book.nodes.length
        metrics.encoded.textContent=bytes(encoded)
        metrics.cache.textContent=bytes(resident)+' / '+bytes(config.cache_kib*1024)
        metrics.gpu.textContent=bytes(slots*6144)+' / '+bytes(config.gpu_kib*1024)
        const reasons=steps===null?[]:[tr('第 ','Step ')+steps+tr(' 帧','')]
        if(pending)reasons.push(tr('待细化 ','Pending ')+pending)
        if(cache)reasons.push(tr('缓存受限 ','Cache limited ')+cache)
        if(gpu)reasons.push(tr('显存受限 ','GPU limited ')+gpu)
        if(!pending&&!gpu&&!cache)reasons.push(tr('已达到目标精度','Target reached'))
        const value=reasons.join(' · ')
        if(value!==last)status.textContent=last=value
        details.textContent=node?'#'+node.i+' · '+tr('层级 ','Level ')+node.depth+' · '+node.faces+tr(' 三角形',' tris')+
            ' · '+bytes(node.bytes):tr('点选模型，检查该页层级与大小。','Pick a page to inspect its level and size.')
    }
    update()
    return {root,config,report,reads:()=>steps===null?Infinity:steps*config.load_pages}
}
