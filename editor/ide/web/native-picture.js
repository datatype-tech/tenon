import {tr,el,span,btn,blob,download,stem,blank} from './core.js'
import {pairedGrid} from './frame-reader.js'
import {frameLabel,frameName,samples,transport} from './native-sequence.js'
import {difference} from './native-difference.js'
import {split} from './graphics-split.js'
import {inspectImage} from './image-view.js'

/** Combine only named render stages. These timings exclude display pacing and inserted frames. */
export function measurements(result){
    const times=Array(result.inputs.length).fill(0)
    for(const event of result.trace.traceEvents){
        if(event.cat!=='tenon'||event.ph!=='X')continue
        const i=event.args.frame
        if(Number.isInteger(i)&&i>=0&&i<times.length)times[i]+=event.dur/1000
    }
    const ordered=[...times].sort((a,b)=>a-b)
    const changes=result.inputs.filter((v,i,a)=>!i||a[i-1]!==v)
    const generated=result.session?.generated??[...result.log.matchAll(/Tenon NGX: generated=(\d+) reset=/g)]
        .reduce((sum,m)=>sum+Number(m[1]),0)
    return {times,mean:times.reduce((a,b)=>a+b,0)/times.length,p95:ordered[Math.ceil(times.length*.95)-1],
        changes,frames:times.length,generated}
}

const baselines=new WeakMap()
export function viewer(tab,describe,archive){
    const area=el('div','native-area'),box=el('div','native-picture gfx-screen')
    const before=el('img','gfx-input'),after=el('img','gfx-output')
    const left=span('','gfx-original'),right=span('','gfx-label')
    const tools=el('div','native-actions row'),metrics=el('div','native-metrics row')
    const divider=split(box,{tab:{}})
    const slider=box.querySelector('input')
    slider.setAttribute('aria-label',tr('基准图与当前渲染分界','Divider between reference and current render'))
    before.draggable=after.draggable=false
    box.prepend(before,after,left,right)
    area.append(blank('Camera',tr('用本机渲染关卡','Render a local level'),tr('读取当前草稿和画质文件，其他资产取自磁盘。','Uses the current draft and graphics settings. Other assets come from disk.')))
    let stale=false,current,reference=baselines.get(tab),selected,comparison
    const reel=transport(paint,archive),delta=difference(box,before,after,divider,reel.pause)
    const filename=()=>current.name+(current.review?'-'+frameName(selected.index,selected.slot):'')+'.png'
    const same=()=>!!reference&&reference.path===current.path&&reference.width===current.width&&
        reference.height===current.height&&reference!==current
    const clearPin=()=>reference===current||!!reference?.grid
    const pin=btn('Columns2',tr('保留本次渲染作为对比基准','Keep this render as the reference'),()=>{
        reel.pause()
        if(reference!==current)reference?.dispose?.()
        reference=clearPin()?null:current
        if(reference)baselines.set(tab,reference)
        else baselines.delete(tab)
        draw()
    },tr('设为基准','Set reference'),'solid native-pin',14)
    const pixels=btn('ZoomIn',tr('打开像素检查器','Open pixel inspector'),()=>area.closest('dialog').close('pixels'),tr('检查像素','Inspect pixels'),'solid',14)
    const save=btn('Download',tr('导出原始 PNG','Export original PNG'),()=>download(selected.url,filename()),'PNG','solid',14)
    const trace=btn('Download',tr('导出完整性能记录，可用 tenon frames 打开','Export the full trace for tenon frames'),
        ()=>blob(JSON.stringify(current.trace),current.name+'.json','application/json'),tr('性能记录','Trace'),'solid',14)
    tools.append(pin,pixels,delta.toggle,delta.status,el('div','fill'),save,trace)
    tools.hidden=metrics.hidden=true
    function paint(item,other,source){
        selected=item;comparison=other
        before.alt=other?source.title:''
        if(other)before.src=other.url
        else before.removeAttribute('src')
        const label=(take,sample)=>take.review?frameLabel(sample)+' · '+take.label.split(' · ')[0]:take.label
        const type=source===current?tr('上一张 · ','Previous · '):tr('基准 · ','Reference · ')
        left.textContent=other?type+label(source,other):''
        left.hidden=!other
        right.textContent=(stale?tr('上次渲染 · ','Last render · '):other?tr('当前 · ','Current · '):'')+label(current,item)
        left.title=before.alt
        right.title=current.title
        after.src=item.url;after.alt=current.title
        delta.show(!!other)
    }
    function local(result,req,label){
        const hz=result.samplingHz
        const short=label.replace('CPU · Embree','CPU')+' · '+result.inputs.length+tr(' 帧',' frames')
        const title=short+' · '+req.width+' × '+result.height+(hz?' · '+hz+' fps':'')
        const suffix=req.referenceScale?'-reference-'+hz+'fps':''
        return {...result,backend:req.backend==='dlss'?'dlss':result.backend,path:req.path,
            name:stem(req.path)+'-'+req.backend+suffix,label:short,title,orbit:req.orbit,
            stats:measurements(result),samples:samples(result)}
    }
    function draw(){
        const m=current.stats,show=same()
        reel.load(current,show?reference:null)
        if(!current.review){
            const item=current.samples.at(-1)
            const other=show&&reference.review?reference.samples.find(row=>row.index===item.index&&!row.slot):null
            paint(item,show&&!reference.review?reference.samples.at(-1):other,reference)
        }
        pin.lastChild.textContent=clearPin()?tr('取消基准','Clear reference'):reference?tr('替换基准','Replace reference'):tr('设为基准','Set reference')
        pin.title=pin.lastChild.textContent
        pin.setAttribute('aria-label',pin.title)
        pin.setAttribute('aria-pressed',clearPin())
        describe?.(current,reference)
        const metric=(label,value)=>{
            const box=el('div','stack')
            box.append(span(label,'muted small'),span(value,'mono'))
            return box
        }
        const offline=!!current.dispose
        trace.hidden=offline
        const sizes=metric(offline?tr('采样输入','Sample input'):tr('内部采样','Input'),m.changes.at(-1).replace('x',' × '))
        sizes.title=m.changes.join(' → ')
        metrics.replaceChildren(metric(tr('实际绘制','Rendered'),m.frames+tr(' 帧',' frames')))
        if(Number.isFinite(m.mean)){
            const sampled=offline&&m.recorded<m.frames
            metrics.append(metric(sampled?tr('样本均值','Sample average'):tr('平均耗时','Average'),m.mean.toFixed(2)+' ms'),
                metric(sampled?tr('样本 P95','Sample P95'):'P95',m.p95.toFixed(2)+' ms'))
        }
        metrics.append(sizes)
        if(!offline)metrics.append(metric(tr('尺寸切换','Resizes'),m.changes.length-1+tr(' 次',' times')))
        else metrics.append(metric(tr('输出','Output'),current.width+' × '+current.height))
        if(m.skip)metrics.append(metric(tr('已排除预热','Warm-up excluded'),String(m.skip)))
        if(current.pipelinesReused)metrics.append(metric(tr('启动','Startup'),tr('管线已复用','Pipeline reused')))
        if(m.generated)metrics.append(metric(tr('插入帧','Generated'),String(m.generated)))
        if(reference&&!show&&reference!==current){
            const hint=offline?tr('请使用相同输出尺寸','Match the output dimensions'):
                tr('相同场景和输出尺寸可对比','Compare renders with the same scene and output size')
            metrics.append(span(hint,'small muted'))
        }
        tools.hidden=metrics.hidden=false
        area.replaceChildren(box)
    }
    return {area,tools,metrics,review:reel.root,pause:reel.pause,
        close(){
            reel.close()
            if(reference?.dispose){
                reference.dispose()
                baselines.delete(tab)
            }
            if(current!==reference)current?.dispose?.()
        },
        imported(take,base){
            const other=current?.grid?null:current
            if(take.grid?other&&!pairedGrid(other,take):!pairedGrid(take,base??reference))
                throw Error(tr('基准与原始 ZIP 或采样时刻不匹配，请核对文件或取消基准。',
                    'Reference and source ZIP or sample times do not match. Check the files or unpin the reference.'))
            const next=take.grid&&other?other:take
            const pinned=take.grid?take:base??reference
            for(const prior of new Set([current,reference]))
                if(prior!==next&&prior!==pinned)prior?.dispose?.()
            current=next
            reference=pinned
            if(reference)baselines.set(tab,reference)
            stale=false
            box.style.aspectRatio=take.width+' / '+take.height
            box.style.setProperty('--review-width',Math.min(118,52*take.width/take.height)+'dvh')
            draw()
        },
        previous(){
            reel.pause()
            stale=true
            if(current)right.textContent=tr('上次渲染 · ','Last render · ')+current.label
        },
        pair(row,base){
            stale=false
            current=local(row.result,row.request,row.label)
            Object.assign(current.stats,row.timing)
            reference=local(base.result,base.request,base.label)
            draw()
        },
        show(result,req,label){
            reference=baselines.get(tab)
            stale=false
            current=local(result,req,label)
            draw()
        },
        reference(result,req,label){
            reference=local(result,req,label)
            baselines.set(tab,reference)
            draw()
        },
        async inspect(){
            reel.pause()
            if(comparison)await before.decode()
            await inspectImage(after,filename(),comparison?before:null)
        }
    }
}
