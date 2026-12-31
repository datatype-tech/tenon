import {$,t,api,message,lang,size} from './text.js'
import {icon} from './icons.js'
import {quickPlay} from './games.js'
import {choices} from './choices.js'
import {picker} from './picker.js'
import {review} from './upgrade.js'
import {maintenance} from './uninstall.js'

const workingPhases=['extract','commit','verify','rescan','repair','restoring','adding','upgradeCheck','updating','uninstalling']
const panel=$('status')
const plan=$('plan')
let games,machine,status,config,options,interrupted=false,timer,closed=false
for(const i of document.querySelectorAll('i[data-icon]'))i.replaceWith(icon(i.dataset.icon))
function translate(){
    document.documentElement.lang=lang()==='zh'?'zh-CN':'en'
    document.title='Tenon Engine · '+t('product')
    for(const node of document.querySelectorAll('[data-i18n]'))node.textContent=t(node.dataset.i18n)
    for(const node of document.querySelectorAll('[data-title]')){
        node.title=t(node.dataset.title)
        node.setAttribute('aria-label',node.title)
    }
    if(status)draw(status)
    if(!plan.hidden)config?.redraw()
}
function action(key,fn,primary=false,group=panel.querySelector('.actions')){
    const button=document.createElement('button')
    button.textContent=t(key)
    if(primary)button.className='primary'
    button.onclick=async()=>{
        button.disabled=true
        try{await fn()}catch(e){$('detail').textContent=message(e.message)}
        finally{button.disabled=false}
    }
    group.append(button)
    return button
}

/** Reserve the editor window within the click. A popup blocker leaves a normal link. */
async function workspace(){
    const win=window.open('about:blank','_blank')
    if(win)win.opener=null
    try{
        const {url}=await api('projects',{language:lang()})
        if(win&&!win.closed)win.location.replace(url)
        else{
            const link=document.createElement('a')
            link.target='_blank'
            link.rel='noopener'
            link.href=url
            link.textContent=t('projects')+' ↗'
            $('detail').append(document.createElement('br'),link)
        }
    }catch(e){
        win?.close()
        throw e
    }
}

function draw(next){
    $('prepare').hidden=true
    status=next
    const play=$('play')
    play.hidden=true
    play.replaceChildren()
    const phase=next.phase,done=phase==='done',error=phase==='error'
    plan.hidden=phase!=='setup'
    panel.hidden=!plan.hidden
    const working=workingPhases.includes(phase)
    const checking=['verify','verified','rescan','upgradeCheck'].includes(phase)||(error&&next.path)
    const repairing=['repair','restoring'].includes(phase)||next.repair
    $('close').disabled=working||closed
    $('language').disabled=closed
    if(!plan.hidden)return
    panel.querySelector('.status-icon').replaceChildren(icon(error?'error':working?'install':'done'))
    const change=['upgradeReady','upgraded','updating','upgradeCheck'].includes(phase)
    const title=closed?'closed':error?(repairing?'repairFailed':checking?'checkStopped':'failed'):
        change?(interrupted?'cancelling':phase):['removed','uninstalled','uninstalling'].includes(phase)?phase
            :done?'done':phase==='added'?'added':phase==='adding'?'adding'
            :phase==='repaired'?'repaired':phase==='verified'?'verified':
        interrupted?'cancelling':checking?'checking':repairing?'repairing':'installing'
    panel.querySelector('h1').textContent=t(title)
    $('progress').hidden=!working
    const actions=panel.querySelector('.actions')
    const detail=$('detail')
    const proposal=review(next)
    if(working){
        const n=next.total?next.current/next.total*100:0
        $('part').textContent=['commit','restoring','uninstalling'].includes(phase)?t(phase):next.group?t(next.group):t(checking?'checking':'verify')
        $('meter').value=n
        $('percent').textContent=Math.floor(n)+'%'
        detail.textContent=t(checking?'readOnly':'verify')+'    '+size(next.current)+' / '+size(next.total)
        if(!actions.querySelector('.cancel')){
            actions.replaceChildren()
            action('cancel',async()=>{
                await api('cancel')
                interrupted=true
                draw(status)
            })
            actions.firstChild.className='cancel'
        }
        actions.firstChild.textContent=t('cancel')
        actions.firstChild.disabled=interrupted||['commit','restoring','uninstalling'].includes(phase)
        return
    }
    actions.replaceChildren()
    if(closed){detail.textContent=t('tab');return}
    if(phase==='upgradeReady'){
        detail.textContent=proposal
        action('retry',()=>{draw({phase:'setup'});config.redraw()})
        action('upgrade',async()=>{
            interrupted=false
            draw(await api('upgrade',{path:next.path}))
            await poll()
        },true)
        return
    }
    if(['verified','repaired','added','upgraded','removed','uninstalled','uninstalling'].includes(phase)){
        maintenance(machine,next,action,state=>{
            interrupted=false
            draw(state)
            poll()
        },()=>{draw({phase:'setup'});config.redraw()},quit)
    }else if(done){
        detail.textContent=t('completed')+'\n'+(next.path||options.path)+(next.shortcutFailed?'\n'+t('shortcutFailed'):'')
        if(options.engine)action('projects',workspace,true)
        action(options.engine?'portable':'launch',()=>api('editor',{language:lang()}),!options.engine)
        action('folder',()=>api('folder'))
        if(options.games){
            const ids=options.titles?.split(',')
            quickPlay(play,options.titles?games.filter(game=>ids.includes(game.project)):games,action)
        }
        action('quit',quit)
    }else{
        const offer=next.error==='fileMismatch'&&next.failed>0
        if(offer){
            detail.textContent=t('fileMismatch',next.failed)+'\n'+next.first+'\n\n'+t('repairHint')
            action('repair',async()=>{
                interrupted=false
                draw(await api('repair',{path:next.path}))
                await poll()
            },true)
        }else{
            detail.textContent=checking&&next.error==='cancelled'?t(repairing?'cancelledRepair':'cancelledCheck'):message(next.error)
            if(['componentConflict','modifiedBuild'].includes(next.error)&&next.first)detail.textContent+='\n'+next.first
            if(next.backup)detail.textContent+='\n\n'+t('recovery')+'\n'+next.backup
        }
        if(config)action('retry',()=>{draw({phase:'setup'});config.redraw()},!offer)
        action('quit',quit)
    }
}

async function poll(){
    clearTimeout(timer)
    try{
        const state=await api('status')
        draw(state)
        if(workingPhases.includes(state.phase))timer=setTimeout(poll,160)
    }catch{draw({phase:'error',error:'disconnected'})}
}
async function quit(){
    try{await api('exit')}catch{if(status?.error!=='disconnected')return}
    closed=true
    draw({phase:'closed'})
    if(window.opener)window.close()
}
async function start(){
    const summary=await api('summary')
    if(closed)return
    $('language').value=summary.locale
    $('version').textContent=summary.version
    $('system').textContent=(summary.platform==='windows'?'Windows':'Linux')+' x64'
    translate()
    const loading=setTimeout(()=>{$('prepare').hidden=closed},150)
    let data
    try{data=await api('init')}finally{clearTimeout(loading)}
    if(closed)return
    games=data.games
    machine=data.machine
    options=data.options
    config=choices(data.machine,options,games)
    picker(data.machine,options)
    options.language=lang()
    draw(data.status)
    translate()
    if(workingPhases.includes(data.status.phase))poll()
    setInterval(()=>{if(!closed)api('status').catch(()=>{})},90000)
}
plan.onsubmit=async e=>{
    e.preventDefault()
    if(!config?.ready()||closed)return
    $('install').disabled=true
    interrupted=false
    try{draw(await api(config.task(),options));await poll()}
    catch(e){config.error(e.message);$('install').disabled=false}
}
$('language').onchange=translate
$('close').onclick=quit
start().catch(()=>{if(!closed)draw({phase:'error',error:'disconnected'})})
