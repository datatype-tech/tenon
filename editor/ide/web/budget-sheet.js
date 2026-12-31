import {tr,el,span,btn,blob} from './core.js'
import {budgetTable,budgetSummary,frameTargets} from './benchmark-budget.js'
import {benchmarkSheet} from './benchmark-sheet.js'
import {planName,planNote} from './device-sheet.js'

const labels={
    recorder:tr('测试记录器','Test recorder'),software:tr('软件渲染','Software'),
    hardware:tr('硬件渲染','Hardware'),other:tr('其他设备','Other device')
}
const ms=value=>value.toFixed(value<10?2:1)+' ms'
const code=i=>String(i+1).padStart(2,'0')

function description(group){
    const a=group.adapter
    const top=el('div','budget-heading')
    const tag=span(labels[group.kind],group.kind==='hardware'?'muted':'test')
    top.append(tag,el('strong','',a.name),span([a.driver,group.platform==='unknown'?'—':group.platform,group.language.toUpperCase()].join(' · '),'muted'))
    top.title=a.vendor+' / '+a.device
    return top
}

/** Select complete reports for the synchronized chart. Jump to the first longest streak on demand. */
function row(item,select,pin,buttons){
    const {name,run,plan,budget:b,index}=item
    const line=el('div','budget-run')
    line.dataset.fit=b.fits
    const title=el('div','budget-plan')
    const method=plan?planName(plan):tr('原生','Native')
    const short=span(code(index)+' · '+name,'muted truncate')
    short.title=name
    const label=el('strong','',method)
    if(plan)label.title=planNote(plan)
    title.append(short,label)
    if(plan)title.append(span(planNote(plan),'muted'))
    else if(item.phase!=='done')title.append(span(item.phase,'warn'))
    const metrics=el('div','budget-values')
    const result=span(b.fits?tr('达标','Within'):tr('未达标','Over'),'budget-result')
    const fps=span(run.fps.toFixed(2)+' FPS','budget-real')
    const p95=span('P95 '+ms(run.p95Ms),'budget-p95')
    const misses=span(tr('超时 ','Over ')+b.misses+' / '+run.frames,'budget-over')
    metrics.append(fps,p95,misses,result)
    const trace=el('div','budget-trace')
    trace.setAttribute('aria-hidden','true')
    for(const slow of b.over)trace.append(el('i',slow?'late':''))
    const start=b.start<0?b.slowest:b.start
    const focus=b.longest?tr('连续超时 ','Streak ')+b.longest+' · #'+(start+1):tr('最慢帧','Slowest')+' · #'+(start+1)
    const jump=btn(null,tr('查看 ','Inspect ')+method+' '+focus,()=>select(index,start),focus,'budget-jump')
    const actions=el('div','budget-choose')
    for(const side of ['A','B']){
        const help=tr('设为对照 ','Set as ')+side+' · '+name
        const button=btn(null,help,()=>pin(side,index),side,'budget-pin')
        button.setAttribute('aria-label',help)
        actions.append(button)
        buttons.push({button,index,side})
    }
    const timing=el('div','budget-trend')
    timing.append(trace,jump,span('+'+ms(b.excessMs),'muted'))
    line.append(title,metrics,actions,timing)
    return line
}

/** Keep the target and A/B selection independent of ordering or recorded frame generation. */
export function budgetSheet(files){
    const root=el('section','budget-sheet')
    const toolbar=el('div','budget-toolbar')
    const target=el('select','budget-target'),title=tr('目标实渲 FPS','Render target FPS')
    target.setAttribute('aria-label',title)
    for(const rate of frameTargets)target.append(new Option(String(rate),rate))
    target.value='60'
    const limit=el('output','budget-limit')
    const list=el('div','budget-list')
    const details=el('div','budget-details')
    let table,frame=0
    const choice={A:0,B:files.length>1?1:-1}
    const buttons=[]
    function download(){
        const name='Tenon-'+table.game+'-'+table.target+'fps-budget.json'
        blob(JSON.stringify(budgetSummary(table),null,2),name,'application/json')
    }
    const save=btn(null,tr('导出帧预算摘要','Export frame budget summary'),download,
        tr('导出摘要','Export summary'),'solid budget-export')
    const link=btn(null,tr('查看所选报告的帧间隔','Inspect selected intervals'),jump,
        tr('查看曲线','View charts'),'solid budget-inspect')
    function jump(){
        details.scrollIntoView({block:'start',behavior:'instant'})
    }
    function charts(){
        for(const {button,index,side} of buttons){
            button.setAttribute('aria-pressed',String(choice[side]===index))
            button.disabled=side==='B'&&files.length===1
        }
        const selected=[files[choice.A],files[choice.B]].filter(Boolean)
        details.replaceChildren(benchmarkSheet(selected,table.target,frame))
        const cursor=details.querySelector('.evidence-cursor')
        const remember=()=>{frame=cursor.valueAsNumber-1}
        cursor.addEventListener('input',remember)
        details.onclick=remember
    }
    function pin(side,index){
        const other=side==='A'?'B':'A'
        if(choice[other]===index)choice[other]=choice[side]
        choice[side]=index
        charts()
    }
    function inspect(index,position){
        frame=position
        pin('A',index)
        jump()
    }
    function render(){
        table=budgetTable(files,Number(target.value))
        limit.textContent=ms(1000/table.target)
        list.replaceChildren()
        buttons.length=0
        for(const batch of table.batches){
            const note=el('p','evidence-note budget-batch')
            note.textContent=batch.name+' · '+tr('共用一次原生测试','One shared native baseline')+' · '+
                batch.passed+' / '+batch.requested+tr(' 项有效',' valid')
            if(batch.phase!=='done'){
                const errors=batch.results.flatMap((p,i)=>p.phase==='done'?[]:['#'+(i+1)+' '+p.mode+' · '+p.phase])
                note.append(el('span','warn',' · '+batch.phase+' · '+errors.join(', ')))
            }
            list.append(note)
        }
        for(const group of table.groups){
            list.append(description(group))
            for(const item of group.items)list.append(row(item,inspect,pin,buttons))
        }
        charts()
    }
    const base=files[0].data
    const label=span(base.game+' · '+base.width+' × '+base.height,'budget-game muted')
    toolbar.append(label,span(title),target,limit,el('i','fill'),save,link)
    const note=el('p','evidence-note',tr('平均值和 P95 都不超过预算才标为达标。色带按顺序显示 40 帧，橙色表示超时，右侧为累计超出时间。插帧不计入实渲帧率。',
        'Both the mean and P95 must fit. Orange marks late frames across 40 intervals. The sum counts only excess time. Generated frames never raise render FPS.'))
    const grouping=el('p','evidence-note',tr('按系统、设备、驱动、语言及测试来源分组。每组先列超时少的记录。选 A 和 B 查看整份报告。',
        'Grouped by platform, device, driver, language and source. Fewest misses first. Pin A and B to inspect complete reports.'))
    target.onchange=render
    root.append(toolbar,note,grouping,list,details)
    render()
    return root
}
