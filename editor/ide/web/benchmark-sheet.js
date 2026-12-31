import {tr,el,span,btn} from './core.js'
import {benchmarkPair} from './benchmark-evidence.js'
import {frameBudget} from './benchmark-budget.js'
import {planName,planNote} from './device-sheet.js'

const ms=value=>value.toFixed(value<10?2:1)+' ms'
const generated=n=>n+tr(' 插帧',' generated')
const title=(name,value)=>span(name+' '+value,'evidence-stat')

function feedback(timing){
    const info=el('div','evidence-clocks')
    if(timing.reflex)info.append(span('Reflex · '+timing.reflex))
    const metrics=[['display',tr('显示间隔','Display interval')],['inputToGpu',tr('输入至 GPU 完成','Input to GPU completion')],
        ['gpu',tr('GPU 渲染','GPU render')]]
    for(const [field,label] of metrics){
        const value=timing[field]
        if(value)info.append(span(label+' · '+value.samples+tr(' 次',' samples')+' · P95 '+ms(value.p95Ms)))
    }
    return info
}

/** Use one vertical scale and a synchronized real-frame cursor for all visible passes. */
function graph(m,plan,peak,move,updates,target){
    const box=el('section','evidence-pass')
    const head=el('div','row')
    const name=plan?planName(plan):tr('原生','Native')
    head.append(el('strong','',name),el('i','fill'))
    if(m.adapter.type==='4')head.append(span(tr('软件渲染','Software'),'test'))
    if(m.test)head.append(span(tr('测试记录器','Test recorder'),'test'))
    const numbers=el('div','evidence-numbers')
    numbers.append(el('strong','',m.fps.toFixed(2)),span(tr('实渲 FPS','render FPS')),
        el('i','fill'),span(m.submitted.toFixed(2)+tr(' 次提交/秒',' presents/s')))
    const stats=el('div','evidence-line')
    stats.append(title(tr('中位数','Median'),ms(m.medianMs)),title('P95',ms(m.p95Ms)),span(generated(m.generated)))
    const bars=el('div','evidence-bars')
    bars.setAttribute('aria-hidden','true')
    const budget=target?frameBudget(m,target):null
    if(budget){
        stats.append(span(budget.misses+tr(' 帧超时',' over'),'budget-misses'))
        const threshold=1e6/(target*peak)
        if(threshold<=1){
            bars.classList.add('measured')
            bars.style.setProperty('--threshold',threshold*100+'%')
        }
    }
    for(const [index,time] of m.intervalsUs.entries()){
        const col=el('i')
        if(budget?.over[index])col.classList.add('over')
        const bar=el('span')
        bar.style.height=(time/peak*100)+'%'
        col.append(bar)
        bars.append(col)
    }
    const slow=m.intervalsUs.indexOf(Math.max(...m.intervalsUs))
    const foot=el('div','row')
    const point=el('output','evidence-sample')
    const worst=btn(null,tr('定位最慢帧','Go to slowest frame'),()=>move(slow),tr('最慢帧','Slowest'),'evidence-worst',12)
    foot.append(point,el('i','fill'),worst)
    const range=m.minWidth===m.maxWidth?m.maxWidth:m.minWidth+'–'+m.maxWidth
    const meta=span([tr('输入宽度 ','Input width ')+range+' px',plan&&planNote(plan)].filter(Boolean).join(' · '),'muted')
    box.append(head,numbers,meta,stats,bars,foot)
    if(m.timing)box.append(feedback(m.timing))
    let last
    updates.push(index=>{
        last?.classList.remove('current')
        last=bars.children[index]
        last.classList.add('current')
        point.classList.toggle('warn',!!budget?.over[index])
        point.textContent='#'+(index+1)+' · '+ms(m.intervalsUs[index]/1000)+' · '+generated(m.generatedPerFrame[index])
    })
    bars.onclick=event=>{
        const rect=bars.getBoundingClientRect()
        const index=Math.floor((event.clientX-rect.left)*m.frames/rect.width)
        move(Math.max(0,Math.min(index,m.frames-1)))
    }
    return box
}

function header({name,data},side){
    const top=el('div','evidence-run')
    const {adapter}=data.native
    const info=el('div','row')
    info.append(span(side,'evidence-id'),el('strong','truncate',name),span(data.game,'truncate'),el('i','fill'),
        span(data.width+' × '+data.height))
    const meta=[data.platform,adapter.name,adapter.driver].filter(Boolean).join(' / ')
    top.append(info,span(meta,'muted'))
    if(data.phase!=='done'){
        top.append(span(tr('仅原生测试完成 · ','Native pass only · ')+data.phase,'warn'))
    }
    if(data.device&&!data.native.test&&!data.device.test){
        const diff=(data.device.fps/data.native.fps-1)*100
        top.append(span(tr('实渲帧率变化 ','Render FPS change ')+(diff>0?'+':'')+diff.toFixed(1)+'%','evidence-delta'))
    }
    return top
}

/** Present throughput and driver feedback separately so interpolated frames never inflate render FPS. */
export function benchmarkSheet(files,target=0,initial=0){
    const {peak,test}=benchmarkPair(files)
    const root=el('section','evidence-timings')
    const controls=el('div','evidence-scale row')
    const slider=el('input','evidence-cursor fill'),index=el('output')
    slider.type='range'
    slider.min=1
    slider.max=40
    slider.setAttribute('aria-label',tr('实渲帧序号','Real frame index'))
    const updates=[]
    function move(i){
        index.textContent=String(i+1).padStart(2,'0')+' / 40'
        slider.value=i+1
        for(const update of updates)update(i)
    }
    slider.oninput=()=>move(slider.valueAsNumber-1)
    controls.append(index,slider,span(tr('量程 ','Scale ')+ms(peak/1000),'muted'))
    root.append(controls)
    files.forEach((file,i)=>{
        const {native,device,plan}=file.data
        const pair=el('div','evidence-pair')
        pair.append(graph(native,null,peak,move,updates,target))
        if(device)pair.append(graph(device,plan,peak,move,updates,target))
        root.append(header(file,i?'B':'A'),pair)
    })
    const hint=tr('柱高表示实渲帧的提交间隔。提交次数包含插帧，不能据此判断屏幕刷新率。',
        'Bars show real-frame intervals. Submissions include generated frames. Display refresh can differ.')
    const note=test?tr('记录器未执行 NVIDIA 推理。','No NVIDIA inference on test recorders. '):''
    root.append(el('p','evidence-note',note+hint))
    if(target)root.append(el('p','evidence-note',
        tr('虚线为实渲预算，橙色标出超时帧。','The dashed line is the render budget. Orange marks over-budget frames.')))
    move(initial)
    return root
}
