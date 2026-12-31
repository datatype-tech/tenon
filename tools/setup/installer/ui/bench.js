import {$,api,lang,t} from './text.js'
import {deviceFor,openDevice} from './device.js'
import {frameReview} from './companions.js'
import {samePlan} from './device-matrix.js'
import {fillOutputs,outputKey,selectedOutput} from './outputs.js'
import {tr} from './device-report.js'
import {phaseText,exportReport} from './bench-report.js'
import {batchFor,selectBatch,batchChoice,drawBatch} from './bench-series.js'

const button=$('benchmark'),dialog=$('benchDialog'),action=$('benchAction'),save=$('benchSave')
const close=$('benchClose'),height=$('benchHeight'),mode=$('benchMode'),state=$('benchPhase'),edit=$('benchEdit')
let selected,entries,game,plan,plans,report,request=false,busy=false,inPlay=false,watch,version=0
const live=status=>['native','device','stopping'].includes(status)
const profile=p=>p.mode.toUpperCase()+(p.rays?' + RR':'')+(p.frames==='off'?'':' · FG '+p.frames)+
    (['on','boost'].includes(p.reflex)?' · Reflex '+p.reflex:'')

/** The native run is available without any optional NVIDIA modules. */
export function benchmarkButton(disabled,playing){
    const previous=inPlay
    inPlay=playing
    if(previous!==playing&&dialog.open&&!busy)render()
    button.title=tr('性能测试','Benchmark')
    button.setAttribute('aria-label',button.title)
    button.disabled=disabled
}

function controls(){
    const blocked=request||busy
    const batch=mode.value==='series'
    close.disabled=blocked
    height.disabled=blocked||mode.value!=='native'
    mode.disabled=blocked||mode.options.length===1
    action.disabled=request||report?.phase==='stopping'||(!busy&&(inPlay||(batch&&batchChoice().length<2)))
    action.textContent=busy?tr('停止测试','Stop'):
        report?.native?tr('重新测试','Run again'):tr('开始测试','Run benchmark')
    save.hidden=!report?.native||blocked
    edit.hidden=!batch||!report?.settings?.series||blocked||!plans.length
    edit.textContent=tr('重选','Reselect')
}

function setup(){
    const current=report?.settings?.series
    $('benchName').textContent=tr(game.title,game.name)
    $('benchTitle').textContent=tr('性能测试','Benchmark')
    $('benchAbout').textContent=tr('固定演示会打开游戏窗口，预热 16 帧，再测量 40 个帧间隔。测试使用临时存档。',
        'A game window runs a fixed demo. After 16 warm-up frames, 40 frame intervals are measured. Saves are temporary.')
    $('benchPreset').textContent=tr('渲染模式','Render mode')
    $('benchSize').textContent=tr('输出分辨率','Output resolution')
    close.setAttribute('aria-label',t('close'))
    save.textContent=tr('导出 JSON','Export JSON')
    mode.replaceChildren(new Option(tr('原生分辨率','Native resolution'),'native'))
    if(plan)mode.add(new Option(tr('原生对比 ','Native vs ')+profile(plan),'compare'))
    if(plan&&(!report||report.settings.device))mode.value='compare'
    plans=batchFor(game)
    selectBatch(plans,current)
    if(current||plans.length){
        mode.add(new Option(tr('批量对比 · ','Batch · ')+(current||plans).length+tr(' 项',' settings'),'series'))
        if(current)mode.value='series'
    }
    fillOutputs(height,report?.settings||plan||{height:540},true)
    controls()
}

function render(){
    busy=live(report?.phase)
    state.dataset.phase=report?.phase||''
    const phase=(!busy&&inPlay)?'playing':report?.phase||'idle'
    state.dataset.state=busy?'active':phase==='done'?'done':phase==='idle'?'idle':'warn'
    state.textContent=phaseText(phase,report)
    if(!busy&&mode.value==='series'&&!plans.length){
        state.textContent+=tr(' 重新检查设备后可再测。',' Repeat the device check to run again.')
    }
    frameReview(report,busy||request)
    const matches=draft=>batchFor(game).some(p=>samePlan(p,draft))
    const review=!inPlay&&plans.length&&selected()===game?draft=>{
        if(inPlay||request||busy||!dialog.open||selected()!==game)return
        if(!matches(draft))return
        dialog.close()
        openDevice(game,draft)
    }:null
    drawBatch(mode.value==='series',report,busy||request,controls,review,matches)
    controls()
}

function changed(){
    if(mode.value==='compare')height.value=outputKey(plan)
    if(mode.value==='series'){
        if(!plans.length){mode.value='native'}
        else height.value=outputKey(plans[0])
    }
    report=null
    render()
}

/** Reopen a completed series even after a reload. Starting a new one requires local checks. */
function restore(next){
    report=next.id&&(live(next.phase)||next.settings.game===game.project)?next:null
    if(report)game=entries.find(entry=>entry.project===report.settings.game)||game
    plan=deviceFor(game)
    if(live(report?.phase))plan=report.settings.device
    const tested=report?.settings.device
    if(!live(report?.phase)&&!report?.settings.series&&
       (plan&&(!tested||!samePlan(plan,tested))||!plan&&tested))report=null
    setup()
}

/** Poll by run number so a stale response cannot stop or replace a newer measurement. */
async function track(op,data={}){
    clearTimeout(watch)
    const stamp=++version
    request=op!=='benchmark-status'||!data.id
    controls()
    try{
        const next=await api(op,data)
        if(stamp!==version)return
        const initial=!data.id&&op==='benchmark-status'
        const updated=initial||next.id!==report?.id||next.phase!==report?.phase||
            next.rows?.length!==report?.rows?.length||op!=='benchmark-status'
        request=false
        if(initial)restore(next)
        else if(updated)report=next
        if(updated)render()
        else controls()
        if(busy)watch=setTimeout(()=>track('benchmark-status',{id:report.id}),650)
    }catch(error){
        if(stamp!==version)return
        request=false
        busy=false
        report={phase:error.message==='busy'?'playing':'failed'}
        render()
    }
}

function open(){
    game=selected()
    plan=deviceFor(game)
    busy=false
    report=null
    setup()
    render()
    dialog.showModal()
    dialog.scrollTop=0
    track('benchmark-status')
}

function run(){
    if(request||action.disabled)return
    if(busy){track('benchmark-stop',{id:report.id});return}
    const device=mode.value==='compare'?plan:undefined
    const series=mode.value==='series'?batchChoice():undefined
    report=null
    request=true
    render()
    track('benchmark',{game:game.project,language:lang(),...selectedOutput(height),device,series})
}

export function benchmarks(current,games){
    selected=current
    entries=games
    button.onclick=open
    mode.onchange=height.onchange=edit.onclick=changed
    action.onclick=run
    save.onclick=()=>exportReport(report)
    close.onclick=()=>dialog.close()
    dialog.oncancel=e=>{if(busy||request)e.preventDefault()}
    dialog.onclose=()=>{if(!dialog.open){version++;clearTimeout(watch)}}
}
