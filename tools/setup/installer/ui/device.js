import {$,api} from './text.js'
import {clearChoices,scanState,inspectPlans} from './device-scan.js'
import {clearBatches,beginBatch,revokePlan,recordPlan} from './bench-series.js'
import {samePlan} from './device-matrix.js'
import {tr,report} from './device-report.js'
import {fillOutputs,outputLabel,selectedOutput} from './outputs.js'

const button=$('device'),dialog=$('deviceDialog'),fields=$('deviceFields')
const check=$('deviceCheck'),apply=$('deviceApply'),reset=$('deviceReset')
const active=new Map(),failed=new Set(),render=$('deviceWindow')
let requestWindow=false
let adapters={},game,plan,last,busy=false,closing=false

export function devices(status){
    adapters=status||{}
    active.clear()
    clearBatches()
    failed.clear()
}
export function deviceFor(entry){return active.get(entry.project)?.plan}

/** Keep overrides local to this window and retire a failed launch exactly once. */
export function deviceButton(entry,disabled,error){
    if(!entry)return
    const key=entry.project
    if(error&&!failed.has(key)){revokePlan(key,deviceFor(entry));active.delete(key);failed.add(key)}
    if(!error)failed.delete(key)
    const current=deviceFor(entry)
    button.hidden=!adapters[key]
    button.disabled=disabled
    button.toggleAttribute('data-active',!!current)
    button.querySelector('span').textContent=current?'DLSS · '+outputLabel(current):'DLSS'
    button.title=tr('DLSS 设备检查','DLSS device check')
    button.setAttribute('aria-label',button.title)
    button.onclick=()=>openDevice(entry)
}

/** Rebuild only when dependent options change. Preserve focus on the controlling selector. */
function options(focus){
    fields.replaceChildren()
    const disabled=adapters[game.project]==='invalid'
    function field(key,label,rows,locked=false){
        const box=document.createElement('label'),select=document.createElement('select')
        select.id='device-'+key
        if(key==='height')fillOutputs(select,plan)
        else{
            for(const [value,text] of rows)select.add(new Option(text,String(value)))
            select.value=String(plan[key])
        }
        select.disabled=locked||disabled||busy
        select.onchange=()=>{
            if(key==='height')Object.assign(plan,selectedOutput(select))
            else plan[key]=rows[select.selectedIndex][0]
            if(key==='rays')plan.model='default'
            if(plan.mode==='dlaa')plan.target=0
            if(plan.frames!=='auto')plan.refresh=0
            clearChoices()
            last=undefined
            if(key==='rays'||key==='mode'||key==='frames')options(key)
            state()
        }
        box.append(label,select)
        fields.append(box)
    }
    const off=tr('关','Off'),auto=tr('自动','Auto')
    field('height',tr('输出分辨率','Output'))
    field('mode',tr('图像模式','Mode'),[
        ['quality',tr('质量','Quality')],['balanced',tr('均衡','Balanced')],
        ['performance',tr('性能','Performance')],['ultra-performance',tr('超级性能','Ultra perf.')],['dlaa','DLAA']
    ])
    field('rays',tr('光线重建','Ray reconstruction'),[[false,off],[true,tr('开启','On')]])
    field('model',tr('模型预设','Model preset'),[
        ['default',tr('驱动默认','Driver default')],...(plan.rays?['D','E','F']:['J','K','L','M']).map(key=>[key,key])
    ])
    field('frames',tr('帧生成','Frame generation'),[
        ['off',off],['auto',auto],...[2,3,4,5,6].map(n=>[n+'x',n+'×'])
    ])
    field('target',tr('动态分辨率','Dynamic resolution'),[
        [0,off],...[30,60,90,120,144,165,240].map(n=>[n,n+' FPS'])
    ],plan.mode==='dlaa')
    field('reflex',tr('Reflex 低延迟','Reflex latency'),[
        ['auto',tr('自动','Auto')],['off',off],['on',tr('开启','On')],['boost',tr('增强','Boost')]
    ])
    if(plan.frames==='auto'){
        const rates=[30,40,45,50,60,72,75,90,100,120,144,165,180,200,240,300,360,480,500,540,600,1000]
        field('refresh',tr('显示目标','Display target'),[
            [0,tr('跟随显示器','Follow display')],...rates.map(n=>[n,n+' Hz'])
        ])
    }
    if(focus)$('device-'+focus).focus()
}

function state(){
    const invalid=adapters[game.project]==='invalid'
    const required=['on','boost'].includes(plan.reflex)
    render.disabled=busy||invalid||required
    render.checked=required||requestWindow
    $('deviceWindowLabel').textContent=required?
        tr('在窗口中验证渲染和 Reflex（必选）','Verify rendering and Reflex in a window (required)'):
        tr('在窗口中验证三帧渲染','Check three rendered frames in a window')
    report(last||{status:busy?'busy':invalid?'missing':'initial'},plan,render.checked)
    scanState(busy||invalid)
    check.disabled=busy||invalid
    apply.disabled=busy||invalid||last?.status!=='ready'
    reset.disabled=busy
    check.textContent=busy?tr('检查中…','Checking…'):tr('检查设备','Check device')
    dialog.setAttribute('aria-busy',String(busy))
}

/** Editing a draft never changes a launch until the user accepts its check. */
export function openDevice(entry,draft){
    game=entry
    clearChoices()
    const selected=draft?{plan:draft}:active.get(game.project)
    plan=selected?{...selected.plan}:{width:1280,height:720,mode:'quality',rays:false,model:'default',frames:'off',target:0,refresh:0,reflex:'auto'}
    last=selected?.report
    requestWindow=!!last?.window&&!['on','boost'].includes(plan.reflex)
    $('deviceGame').textContent='VULKAN  /  '+tr(game.title,game.name)
    $('deviceHeading').textContent=tr('DLSS 设备检查','DLSS device check')
    $('deviceClose').setAttribute('aria-label',tr('关闭','Close'))
    reset.textContent=tr('使用游戏设置','Use game settings')
    apply.textContent=tr('本次使用','Apply for session')
    options()
    state()
    dialog.showModal()
    dialog.scrollTop=0
}

render.onchange=()=>{
    requestWindow=render.checked
    clearChoices()
    last=undefined
    state()
}

function pick(item){
    if(busy)return
    plan={...item.plan}
    last=item.report
    options()
    state()
}

/** A failed recheck also revokes the earlier launch choice, even when another option passes. */
function record(item){
    const previous=active.get(game.project)
    if(item.report.status!=='ready'&&previous&&samePlan(previous.plan,item.plan)){
        active.delete(game.project)
        deviceButton(game,button.disabled,false)
    }
}

async function inspect(compare){
    if(busy)return
    busy=true
    last=undefined
    state()
    options()
    let selected
    if(compare)beginBatch(game.project)
    const update=item=>{recordPlan(game.project,item,compare);record(item)}
    try{selected=await inspectPlans(game,plan,render.checked,compare,()=>closing,update,pick)}
    catch{clearChoices()}
    finally{
        busy=false
        if(closing)dialog.close()
        else{
            pick(selected||{plan,report:{status:'failed'}})
            const next=compare?$('deviceChoices').querySelector('[aria-pressed=true]'):null
            const target=next||(apply.disabled?check:apply)
            target.focus()
        }
        closing=false
    }
}

check.onclick=()=>inspect(false)
$('deviceScan').onclick=()=>inspect(true)

function commit(use){
    if(busy)return
    if(use)active.set(game.project,{plan:{...plan},report:last})
    else active.delete(game.project)
    deviceButton(game,button.disabled,failed.has(game.project))
    dialog.close()
}
apply.onclick=()=>{if(last?.status==='ready')commit(true)}
reset.onclick=()=>commit(false)
function close(){
    if(!busy)dialog.close()
    else if(!closing){
        closing=true
        api('stop-check').catch(()=>{})
    }
}
$('deviceClose').onclick=close
dialog.oncancel=event=>{event.preventDefault();close()}
