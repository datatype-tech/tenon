import {$,api,lang,t} from './text.js'
import {tr} from './device-report.js'
import {builderState} from './companions.js'

const button=$('adapter'),dialog=$('adapterDialog'),close=$('adapterClose')
const pick=$('adapterPick'),reset=$('adapterReset'),next=$('adapterNext')
const libraries=$('runtimeDetails'),choose=$('runtimePick'),clear=$('runtimeReset')
const note=$('adapterNote'),source=$('adapterSource'),details=$('adapterDetails')
let state,update,entry,busy=false,unreachable=false,timer

/** Update the active profile only when its underlying file selection changes. */
function accept(report){
    const changed=report.revision!==state?.revision||report.outcome==='changed'||
        JSON.stringify(report.games)!==JSON.stringify(state.games)
    if(changed||report.runtime?.changed)details.open=libraries.open=false
    state=report
    update(state.games,changed)
}

export function bindAdapter(initial,selected,callback){
    entry=selected
    update=callback
    button.hidden=!initial
    if(!initial)return
    accept(initial)
    if(initial.picking)refresh()
}

export function adapterButton(disabled){
    button.title=tr('配置 DLSS','Configure DLSS')
    button.setAttribute('aria-label',button.title)
    button.disabled=disabled||!state||busy||state.picking
    button.toggleAttribute('data-active',state?.source==='session'||state?.runtime?.source==='session')
}

export function picking(){
    return busy||!!state?.picking
}

function message(ready,waiting){
    if(busy&&!state.picking)return tr('正在检查文件…','Checking file…')
    if(waiting)return tr('请在系统窗口中选择文件，或取消选择。','Choose a file in the system dialog or cancel.')
    if(unreachable)return tr('操作失败。请先退出运行中的游戏，再重试。','Close any running game and try again.')
    switch(state.outcome){
    case 'invalid-runtime':return tr('未能验证此目录中的 NVIDIA x64 运行库，已保留原设置。',
        'Could not verify the NVIDIA x64 libraries in that folder. Previous settings kept.')
    case 'unavailable-runtime':return tr('无法打开系统文件选择器。可设置 TENON_NGX_RUNTIME_DIR 后重启游戏库。',
        'No system file picker. Set TENON_NGX_RUNTIME_DIR and restart the library.')
    case 'invalid':return tr('文件与当前平台不匹配，已保留原设置。',
        'The file is incompatible. Your previous settings are unchanged.')
    case 'changed':return tr('适配器已变更或移除，请重新选择文件。',
        'The adapter has changed or is missing. Choose the file again.')
    case 'unavailable':return tr('无法打开系统文件选择器。可设置 TENON_NGX_MODULE_PATH 后重启游戏库。',
        'No system file picker. Set TENON_NGX_MODULE_PATH and restart the library.')
    case 'cancelled':return tr('已取消，保留原设置。','Selection cancelled. Previous settings kept.')
    }
    if(state.runtime?.changed)return tr('运行库已变更或移除，请重新选择文件。','Runtime files changed or are missing. Select a library again.')
    if(ready)return tr('检测通过后，可为当前游戏启用 DLSS。',
        'Test your graphics settings before enabling DLSS for this game.')
    if(state.games[entry().project]==='invalid')return tr('找不到指定的适配器，请选择可用文件。',
        'The configured adapter is unavailable. Select a valid file.')
    return tr('未找到此游戏的适配器。使用原画质仍可正常游玩。',
        'No adapter found for this game. You can still play with the default settings.')
}

function origin(source){
    if(source==='session')return tr('本次会话','This session')
    if(source==='environment')return tr('环境变量','Environment variable')
    return tr('自动查找','Automatic')
}

/** A visual break at the midpoint keeps narrow screens readable without changing copied text. */
function checksum(code,hash){
    code.replaceChildren(hash.slice(0,32),document.createElement('wbr'),hash.slice(32))
}

/** Show detected files without claiming the driver supports the corresponding modes. */
function listRuntime({source,files=[],changed}={},waiting){
    const local=source==='session',status=$('runtimeSource')
    $('runtimeLabel').textContent=tr('NVIDIA 运行库','NVIDIA runtime')
    status.textContent=changed?tr('文件已变更','Files changed'):origin(source)
    status.toggleAttribute('data-ready',local&&!changed)
    status.toggleAttribute('data-changed',!!changed)
    const modes={
        dlss:tr('超分辨率','Super Resolution'),dlssd:tr('光线重建','Ray Reconstruction'),dlssg:tr('帧生成','Frame Generation')
    }
    const found=[...new Set(files.map(file=>modes[file.feature]))]
    $('runtimeHint').textContent=changed?tr('请重新选择可信目录中的文件。','Select a file from a trusted folder again.'):
        local?found.join(' · '):source==='environment'?'TENON_NGX_RUNTIME_DIR':
        tr('可选。选择任一 DLSS 运行库，使用它所在的目录。','Optional. Choose any DLSS library to use its folder.')
    choose.querySelector('span').textContent=local?tr('更换运行库','Replace'):tr('指定运行库','Select file')
    choose.setAttribute('aria-label',tr('选择 NVIDIA 运行库','Select NVIDIA runtime file'))
    clear.textContent=tr('恢复默认','Use default')
    clear.setAttribute('aria-label',tr('恢复默认运行库','Reset NVIDIA runtime'))
    clear.hidden=!local
    choose.disabled=clear.disabled=waiting
    libraries.hidden=!files.length||changed
    $('runtimeCount').textContent=tr(`${files.length} 个文件`,`${files.length} file${files.length===1?'':'s'}`)+' · SHA-256'
    $('runtimeFiles').replaceChildren(...files.flatMap(file=>{
        const name=document.createElement('bdi'),digest=document.createElement('code')
        name.textContent=file.name
        checksum(digest,file.hash)
        return [name,digest]
    }))
}

function paint(){
    const local=state.source==='session',waiting=busy||state.picking
    const ready=state.games[entry().project]==='present'
    $('adapterHeading').textContent=tr('DLSS 配置','DLSS setup')
    $('adapterTrust').textContent=tr('设备检查会运行所选适配器及目录中的运行库。请仅选择可信文件和目录。退出游戏库后恢复默认。',
        'Use a trusted adapter and runtime folder. The device check runs their code. Your choices last until you exit the library.')
    $('moduleLabel').textContent=tr('Tenon 适配器','Tenon adapter')
    source.textContent=origin(state.source)
    listRuntime(state.runtime,waiting)
    source.toggleAttribute('data-ready',ready)
    $('adapterFile').textContent=state.source==='environment'?'TENON_NGX_MODULE_PATH':state.file
    details.hidden=!state.hash
    checksum($('adapterDigest'),state.hash||'')
    close.setAttribute('aria-label',t('close'))
    reset.textContent=tr('恢复默认','Use default')
    reset.setAttribute('aria-label',tr('恢复默认适配器','Reset Tenon adapter'))
    pick.setAttribute('aria-label',tr('选择 Tenon 适配器','Choose Tenon adapter'))
    reset.hidden=!local
    pick.querySelector('span').textContent=local?tr('更换文件','Replace'):tr('选择文件','Choose file')
    next.textContent=tr('检查设备','Device check')
    next.hidden=!ready
    pick.classList.toggle('primary',!ready)
    builderState(waiting)
    reset.disabled=pick.disabled=next.disabled=close.disabled=waiting
    note.textContent=message(ready,waiting)
    note.toggleAttribute('data-warning',!waiting&&(unreachable||state.runtime?.changed||
        ['invalid','changed','unavailable','invalid-runtime','unavailable-runtime'].includes(state.outcome)))
}

/** Poll while the OS picker is open. No local path is submitted by the browser. */
async function refresh(action='adapter-status'){
    clearTimeout(timer)
    busy=true
    unreachable=false
    if(dialog.open)paint()
    try{
        const report=await api(action,{language:lang()})
        busy=false
        if(!state.picking&&action==='adapter-status'&&report.outcome!=='changed')report.outcome=''
        accept(report)
    }catch{
        unreachable=true
        busy=false
        if(state.picking)accept({...state,picking:false})
    }
    paint()
    if(state.picking)timer=setTimeout(refresh,500)
}

button.onclick=()=>{
    $('adapterLaunch').replaceChildren()
    details.open=libraries.open=false
    paint()
    dialog.showModal()
    refresh()
}
dialog.oncancel=event=>{if(picking())event.preventDefault()}
close.onclick=()=>dialog.close()
choose.onclick=()=>refresh('runtime-pick')
clear.onclick=()=>refresh('runtime-reset')
pick.onclick=()=>refresh('adapter-pick')
reset.onclick=()=>refresh('adapter-reset')
next.onclick=()=>{
    dialog.close()
    $('device').click()
}
