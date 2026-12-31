import {tr,el,span,btn,icon} from './core.js'
import {checkedJSON} from './json-data.js'
import {deviceEvidence,requireValue} from './device-evidence.js'
import {benchmarkEvidence} from './benchmark-evidence.js'
import {benchmarkSheet} from './benchmark-sheet.js'
import {maxBenchmarks} from './benchmark-budget.js'
import {benchmarkSeries,combineFiles} from './benchmark-series.js'
import {budgetSheet} from './budget-sheet.js'
import {deviceSheet} from './device-sheet.js'

async function readFile(file){
    requireValue(file.size<=256*1024&&/\.json$/i.test(file.name))
    const source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
    const doc=checkedJSON(source,tr('设备报告','Device report'))
    if(doc.format==='tenon.benchmark-series.v1')return benchmarkSeries(file.name,doc)
    return {name:file.name,data:doc.format==='tenon.benchmark.v1'?benchmarkEvidence(doc):deviceEvidence(doc)}
}

/** Keep file data out of the workspace, history and server. A failed import preserves the open pair. */
export function reportPanel(remember=()=>{}){
    const body=el('div','evidence-panel stack'),bar=el('div','evidence-actions row')
    const area=el('div','evidence-area scroller'),input=el('input','evidence-file')
    const status=el('div','evidence-status small')
    status.setAttribute('role','status')
    input.type='file'
    input.multiple=true
    input.hidden=true
    input.accept='.json,application/json'
    const intro=el('div','evidence-intro')
    intro.append(icon('Cpu',32),el('strong','',tr('把游戏库报告拖到这里','Drop game library reports here')),
        span(tr('可对照两份设备报告，或分析最多 20 组性能数据，支持批量报告。','Compare two device reports or analyze up to 20 benchmarks, including batches.')),
        span(tr('在游戏库完成 DLSS 设备检查或性能测试，点击下载图标导出。','Export the DLSS device check or benchmark from the game library.')))
    area.append(intro)
    const choose=btn('FolderOpen',tr('打开本地报告','Open local reports'),()=>input.click(),
        tr('打开报告','Open reports'),'primary evidence-open',14)
    const swap=btn('RefreshCw',tr('交换两份报告','Swap reports'),()=>show([...current].reverse(),budget),
        tr('交换','Swap'),'solid evidence-swap',14)
    const toggle=btn(null,tr('切换帧预算与逐帧曲线','Switch between budget and frame charts'),
        ()=>show(current,!budget),tr('帧预算','Frame budget'),'solid evidence-budget')
    let current=[],closed=false,budget=false
    swap.hidden=toggle.hidden=true
    bar.append(input,choose,swap,toggle,span(tr('仅在本机读取','Local files only'),'muted small'))
    body.append(bar,status,area)
    function show(next,inspect=next.length>2||next.some(row=>row.batch)){
        const format=next[0].data.format
        requireValue(next.every(file=>file.data.format===format))
        const benchmark=format==='tenon.benchmark.v1'
        requireValue(benchmark||next.length<=2)
        const view=benchmark?(inspect?budgetSheet(next):benchmarkSheet(next)):deviceSheet(next)
        area.replaceChildren(view)
        area.scrollTop=0
        current=next
        budget=benchmark&&inspect
        toggle.hidden=!benchmark||next.length>2
        toggle.setAttribute('aria-pressed',String(budget))
        swap.hidden=current.length!==2||budget
        status.textContent=''
    }
    async function open(files,inspect){
        if(closed||choose.disabled||!files.length)return
        choose.disabled=swap.disabled=toggle.disabled=true
        body.setAttribute('aria-busy','true')
        try{
            requireValue(files.length<=maxBenchmarks)
            const next=combineFiles(await Promise.all(files.map(readFile)))
            if(!closed){
                show(next,inspect)
                remember(files)
            }
        }catch{
            if(!closed)status.textContent=tr('选择同一游戏的同类报告。设备报告最多 2 份，最多 20 组同尺寸性能数据，每份最多 256 KiB。',
                'Use up to 2 device reports or 20 same-size benchmarks for one game. Limit each file to 256 KiB.')
        }finally{
            choose.disabled=swap.disabled=toggle.disabled=false
            body.removeAttribute('aria-busy')
        }
    }
    input.onchange=()=>{open([...input.files]);input.value=''}
    body.ondragover=event=>{
        event.preventDefault()
        event.stopPropagation()
        if(!choose.disabled)body.classList.add('dragging')
    }
    body.ondragleave=event=>{
        if(!body.contains(event.relatedTarget))body.classList.remove('dragging')
    }
    body.ondrop=event=>{
        event.preventDefault()
        event.stopPropagation()
        body.classList.remove('dragging')
        open([...event.dataTransfer.files])
    }
    function close(){
        closed=true
        area.replaceChildren()
        current=[]
    }
    return {body,open,close}
}
