import {$} from './text.js'
import {samePlan} from './device-matrix.js'
import {tr} from './device-report.js'
import {showBudget} from './bench-choice.js'
import {drawReport,phaseText} from './bench-report.js'

const batches=new Map()
const root=$('benchQueue'),list=$('benchPlans'),count=$('benchCount')
let choices=[],selected=[],focus

/** Only the last batch for each game is offered. Revisiting a failed plan revokes it immediately. */
export function clearBatches(){batches.clear()}
export function beginBatch(key){batches.set(key,[])}
export function revokePlan(key,plan){
    if(plan&&batches.has(key))batches.set(key,batches.get(key).filter(p=>!samePlan(p,plan)))
}
export function recordPlan(key,item,compare){
    if(item.report.status!=='ready')revokePlan(key,item.plan)
    else if(compare)batches.get(key)?.push({...item.plan})
}
export function batchFor(game){
    const values=batches.get(game.project)
    return values?.length>=2?values:[]
}

function label(plan){
    const mode={quality:tr('质量','Quality'),balanced:tr('均衡','Balanced'),performance:tr('性能','Performance'),
        'ultra-performance':tr('超级性能','Ultra perf.'),dlaa:'DLAA'}[plan.mode]
    const kind=plan.rays?'RR':plan.mode==='dlaa'?'AA':'SR'
    const fg=plan.frames==='off'?'':plan.frames==='auto'?' + FG Auto':' + FG '+plan.frames
    return mode+' · '+kind+(plan.model==='default'?'':' '+plan.model)+fg
}

export function batchChoice(){return choices.filter((_,i)=>selected[i])}

/** Each checkbox selects an already checked plan. Nothing is applied to the user's game settings. */
export function selectBatch(plans,current){
    choices=plans
    selected=plans.map(p=>!current||current.some(q=>samePlan(p,q)))
    focus=undefined
}

function showCount(){
    const total=batchChoice().length
    count.textContent=tr('选择至少两项 · 已选 '+total,'Select at least two · '+total+' selected')
}

function choose(plan,index,changed,locked){
    const row=document.createElement('label'),box=document.createElement('input')
    box.type='checkbox'
    box.checked=selected[index]
    box.disabled=locked
    box.onchange=()=>{
        selected[index]=box.checked
        showCount()
        changed()
    }
    row.append(box,label(plan))
    list.append(row)
}

function result(plan,index,report,inspect){
    const row=document.createElement('button'),value=document.createElement('span')
    const item=report.rows?.[index],sample=item?.device
    const active=!item&&report.phase==='device'&&index===(report.rows?.length||0)
    row.type='button'
    row.disabled=!sample
    row.dataset.state=sample?'done':item?'warn':active?'active':'waiting'
    row.setAttribute('aria-pressed',String(index===focus))
    value.textContent=sample?sample.fps.toFixed(sample.fps<10?2:1)+' FPS':
        active?tr('测试中','Running'):item?tr('未通过','Failed'):'—'
    if(item&&!sample)row.title=phaseText(item.phase)
    row.append(label(plan),value)
    row.onclick=()=>{
        focus=index
        for(const other of list.children)other.setAttribute('aria-pressed',String(other===row))
        inspect()
    }
    list.append(row)
}

/** Retain the selected graph when another pass completes. All samples share one native baseline. */
export function drawBatch(visible,report,locked,changed,review,matches){
    showBudget(null)
    root.hidden=!visible
    if(!visible){drawReport(report);return}
    list.replaceChildren()
    const settings=report?.settings,plans=settings?.series
    $('benchShared').textContent=tr('按顺序运行，共用一次原生测试。不会更改游戏启动选项。',
        'Runs in sequence with one native baseline. Game settings stay unchanged.')
    if(!plans){
        showCount()
        choices.forEach((p,i)=>choose(p,i,changed,locked))
        drawReport(null)
        return
    }
    const rows=report.rows||[],passes=rows.filter(item=>item.device).length
    count.textContent=tr('已测 '+rows.length+' / '+plans.length+' · 有效 '+passes,
        rows.length+' / '+plans.length+' tested · '+passes+' valid')
    if(!rows[focus]?.device)focus=rows.findIndex(row=>row.device)
    const inspect=()=>{
        drawReport({...report,settings:{...settings,device:plans[focus]},device:rows[focus]?.device})
        if(!locked)showBudget(report,focus,label,index=>{
            const item=list.children[index]
            item.click()
            item.focus({preventScroll:true})
            item.scrollIntoView({block:'nearest'})
        },review&&plans[focus]&&matches(plans[focus])?review:null)
    }
    plans.forEach((p,i)=>result(p,i,report,inspect))
    inspect()
}
