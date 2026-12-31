import {$,api,lang,t} from './text.js'
import {deviceFor} from './device.js'
import {tr} from './device-report.js'
import {phaseText} from './bench-report.js'
import {fillOutputs,selectedOutput,outputKey,outputLabel} from './outputs.js'
import {loadFrames,clearFrames} from './capture-view.js'

const dialog=$('takeDialog'),button=$('capture'),close=$('takeClose'),run=$('takeRun')
const pair=$('takePair'),dense=$('takeDense')
const mode=$('takeMode'),size=$('takeSize'),status=$('takeState')
let game,device,report,playing=false,waiting=false,timer,version=0
const live=data=>['native','device','reference','stopping'].includes(data?.phase)

/** A capture is an isolated replay and never reads or updates a player save. */
export function captureButton(selected,disabled,running){
    playing=running
    button.disabled=disabled
    button.title=tr('录制帧序列','Capture frames')
    button.setAttribute('aria-label',button.title)
    button.onclick=()=>open(selected)
    if(dialog.open)controls()
}

function controls(){
    const busy=live(report)
    run.disabled=waiting||report?.phase==='stopping'||!busy&&playing
    mode.disabled=dense.disabled=waiting||busy
    pair.hidden=mode.value!=='compare'||!device||!(/^[2-6]x$/).test(device.frames)
    size.disabled=waiting||busy||mode.value==='compare'
    close.disabled=busy||waiting
    run.textContent=busy?tr('停止录制','Stop'):tr('开始录制','Capture')
}

function settings(){
    const plan=device&&device.height<=1080&&(device.width||0)<=1920?device:null
    mode.replaceChildren(new Option(tr('软件渲染','Software'),'software'),new Option('Vulkan','native'))
    if(plan){
        const fg=plan.frames==='off'?'':' + FG '+plan.frames
        const detail=plan.mode.toUpperCase()+(plan.rays?' + RR':'')+fg
        mode.add(new Option(tr('原生对比 ','Native vs ')+detail,'compare'))
        mode.value='compare'
    }
    fillOutputs(size,plan||{width:960,height:540},true,true)
    $('takeTitle').textContent=tr('帧序列','Frame capture')
    $('takeGame').textContent='TENON   /   '+tr(game.title,game.name)
    close.setAttribute('aria-label',t('close'))
    mode.setAttribute('aria-label',tr('渲染方式','Renderer'))
    size.setAttribute('aria-label',tr('画面尺寸','Output size'))
    dense.checked=false
    pair.lastElementChild.textContent=tr('补拍插帧基准 · 按游戏时钟额外重放一次',
        'Render references for generated frames · one extra replay')
    const intro=tr('录制 16 帧固定演示。仅保留最近一次录制，请及时下载。',
        'Capture 16 demo frames. Download before the next run or exit.')
    const hint=plan?'':tr('在设备检查中应用不超过 1920 × 1080 的设置，即可对比 DLSS。',
        'Apply a checked profile up to 1920 × 1080 for DLSS comparison.')
    $('takeBrief').textContent=intro+' '+hint
}

function changed(){
    if(mode.value==='compare')size.value=outputKey(device)
    report=null
    clearFrames()
    status.textContent=playing?phaseText('playing'):tr('就绪','Ready')
    controls()
}

function describe(){
    if(!report?.id)return tr('就绪','Ready')
    const {phase,settings,native,device:other}=report
    const name=settings.game===game.project?'':settings.game+' · '
    const gear=native?native.adapter?.name||'CPU':''
    const stamp=other?.test?tr('测试适配器 · 无 DLSS 推理','Test adapter · No DLSS inference'):
        native?.adapter?.type==='4'?tr('软件设备','Software device'):''
    const note=phase==='native'?tr('正在录制原生画面…','Capturing native frames…'):
        phase==='device'?tr('正在录制重建画面…','Capturing reconstructed frames…'):
        phase==='reference'?tr('正在按插帧时刻补拍实渲基准…','Rendering at the generated frame times…'):
        phase==='unaligned'?tr('无匹配的插帧时刻，已保留原录制。','No matching generated times. Both recordings are available.'):
        report.reference?tr('已核对补拍基准','Reference replay verified'):
        phase==='done'?tr('录制完成','Complete'):phaseText(phase,report)
    return name+[note,outputLabel(settings),gear,stamp].filter(Boolean).join(' · ')
}

/** Match the poll and download to the same request even if a second window starts a capture. */
async function update(action,body={},retries=0){
    clearTimeout(timer)
    const id=++version
    waiting=!(action==='capture-status'&&live(report))
    controls()
    try{
        const result=await api(action,body)
        if(id!==version)return
        report=result.id&&(live(result)||result.settings.game===game.project)?result:null
        if(report?.settings.game===game.project)dense.checked=!!report.settings.reference
        status.textContent=describe()
        if(live(report))timer=setTimeout(()=>update('capture-status',{id:report.id}),500)
        else if(report?.native){
            waiting=true
            controls()
            await loadFrames(report)
        }
    }catch(error){
        if(id!==version)return
        if(live(report)&&action==='capture-status'&&retries<2){
            status.textContent=tr('正在重新读取录制进度…','Retrying capture status…')
            timer=setTimeout(()=>update(action,body,retries+1),750)
            return
        }
        if(live(report)||!report?.native)report=null
        status.textContent=error.message==='busy'?phaseText('playing'):
            tr('无法读取录制结果，请重新录制。','Could not read this capture. Record it again.')
    }finally{
        if(id===version){
            waiting=false
            controls()
        }
    }
}

function open(selected){
    game=selected
    device=deviceFor(game)
    report=null
    settings()
    changed()
    dialog.showModal()
    dialog.scrollTop=0
    update('capture-status')
}

run.onclick=()=>{
    if(run.disabled)return
    if(live(report))return update('capture-stop',{id:report.id})
    clearFrames()
    report=null
    const compare=mode.value==='compare'
    update('capture',{game:game.project,language:lang(),software:mode.value==='software',
        reference:compare&&!pair.hidden&&dense.checked,
        ...selectedOutput(size),device:compare?device:undefined})
}
close.onclick=()=>dialog.close()
mode.onchange=size.onchange=changed
dialog.oncancel=e=>{if(live(report)||waiting)e.preventDefault()}
dialog.onclose=()=>{
    if(dialog.open)return
    version++
    clearTimeout(timer)
    clearFrames()
}
