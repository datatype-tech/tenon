import {$,api,t,lang} from './text.js'
import {devices,deviceButton,deviceFor} from './device.js'
import {icon} from './icons.js'
import {captureButton} from './capture.js'
import {benchmarkButton,benchmarks} from './bench.js'
import {adapterButton,bindAdapter,picking} from './adapter.js'
import {outputs} from './outputs.js'
import {populate,highlight,digits} from './catalog.js'
import {libraryTools} from './companions.js'

const tr=(zh,en)=>lang()==='zh'?zh:en
const run=$('run'),edit=$('edit'),notice=$('notice'),saves=$('saves'),record=$('record')
let games=[],selected,states={},records={},starting=false,opening=false,closed=false,revision=0,timer
for(const node of document.querySelectorAll('[data-icon]'))node.replaceWith(icon(node.dataset.icon))

/** Timed games store 60 Hz ticks, matching the in-game race clock. */
function best(){
    const game=selected?.project,value=records[game]
    record.hidden=!value
    if(!value){record.textContent='';return}
    const seconds=(Math.round(value*100/60)/100).toFixed(2)
    const result=game==='counterform'?value+tr(' 步',' moves'):
        game==='crossing'?value+tr(' 分',' pts'):seconds+tr(' 秒',' s')
    record.textContent=tr('最佳  ','Best  ')+result
}

function buttons(){
    const running=states[selected?.project]==='running'
    const anyRunning=Object.values(states).includes('running')
    adapterButton(closed||starting||anyRunning||!selected)
    benchmarkButton(closed||starting||!selected||picking(),anyRunning)
    captureButton(selected,closed||starting||!selected||picking(),anyRunning)
    run.disabled=closed||running||starting||!selected||picking()
    edit.disabled=closed||opening||!selected
    saves.disabled=closed||!selected
    const failed=states[selected?.project]==='graphics'
    deviceButton(selected,closed||starting||running||picking(),failed)
    if(failed&&!notice.textContent){
        notice.textContent=tr('自选画质下游戏已退出。下次启动将使用游戏原设置。',
            'Game stopped with custom graphics. Next launch uses its normal settings.')
    }
    saves.title=tr('打开存档文件夹','Open save folder')
    saves.setAttribute('aria-label',saves.title)
    edit.querySelector('span').textContent=edit.title=opening?tr('正在打开','Opening…'):tr('编辑工程','Edit project')
    run.querySelector('span').textContent=running?tr('运行中','Running'):
        starting?tr('正在启动','Starting…'):tr('开始游戏','Play')
    for(const row of $('list').children)row.toggleAttribute('data-running',states[row.dataset.game]==='running')
    if(states[selected?.project]==='stopped'&&!notice.textContent){
        notice.textContent=tr('游戏意外退出。可重新启动或用编辑器查看工程。',
            'The game stopped unexpectedly. Relaunch it or open the project in the editor.')
    }
}

/** Keep one selected title, its localized key guide and its native launch actions together. */
function choose(game,scroll=false){
    selected=game
    notice.replaceChildren()
    const index=games.indexOf(game)
    highlight(index)
    $('number').textContent=digits(index+1)+' / '+digits(games.length)
    $('title').textContent=tr(game.title,game.name)
    $('genre').textContent=tr(game.genre,game.category)
    $('keys').textContent=tr(game.controls,game.keys)
    $('cover').src='cover-'+game.project+'.png'
    best()
    buttons()
    if(scroll&&matchMedia('(max-width:740px)').matches)window.scrollTo(0,0)
}

function translate(){
    document.documentElement.lang=tr('zh-CN','en')
    $('label').textContent=t('library')
    document.title='Tenon · '+t('library')
    $('close').setAttribute('aria-label',t('close'))
    $('installed').textContent=tr('已安装','Installed')
    $('total').textContent=digits(games.length)
    populate(games,choose)
    if(selected)choose(selected)
}

function disconnected(){
    closed=true
    buttons()
    notice.textContent=tr('游戏库已关闭。请重新打开 Tenon-Games。','Library closed. Reopen Tenon-Games to continue.')
}

/** Poll quickly when a native player is running, discard stale replies after launches. */
async function refresh(){
    clearTimeout(timer)
    const previous=revision
    try{
        const current=await api('status')
        const ended=Object.keys(states).some(id=>states[id]==='running'&&current[id]!=='running')
        const saved=ended?await api('records'):records
        if(previous===revision&&!starting){states=current;records=saved;best()}
        buttons()
    }catch{disconnected()}
    if(previous===revision&&!closed)timer=setTimeout(refresh,Object.values(states).includes('running')?1200:45000)
}

run.onclick=async()=>{
    const game=selected
    starting=true
    revision++
    notice.replaceChildren()
    buttons()
    try{
        states=await api('play',{game:game.project,language:lang(),device:deviceFor(game)})
        notice.replaceChildren()
    }catch(error){
        if(selected===game)notice.textContent=error.message==='profileError'?t('profileError'):
            tr('无法启动。请用安装助手校验游戏文件。','Launch failed. Verify game files in Setup.')
    }finally{
        starting=false
        revision++
        buttons()
        if(!closed)refresh()
    }
}

saves.onclick=async()=>{
    const game=selected
    notice.replaceChildren()
    try{await api('saves',{game:game.project,language:lang()})}
    catch{
        if(selected===game)notice.textContent=tr('无法打开存档目录。请检查用户目录权限。','Could not open the save folder. Check user folder permissions.')
    }
}

/** Open an editable copy on the persistent origin used by the desktop editor. */
edit.onclick=async()=>{
    const win=window.open('about:blank','_blank')
    if(win)win.opener=null
    opening=true
    notice.replaceChildren()
    buttons()
    try{
        const {url}=await api('edit',{game:selected.project,language:lang()})
        if(win&&!win.closed)win.location.replace(url)
        else{
            const link=document.createElement('a')
            Object.assign(link,{href:url,target:'_blank',rel:'noopener',textContent:tr('打开工程','Open project')+' ↗'})
            notice.replaceChildren(link)
        }
    }catch{
        win?.close()
        notice.textContent=tr('请先关闭正在运行的 Tenon 编辑器，或校验安装。','Close any open Tenon Editor or verify your installation.')
    }finally{
        opening=false
        buttons()
    }
}

$('close').onclick=async()=>{
    try{await api('exit')}catch{}
    disconnected()
    window.close()
}
$('language').onchange=translate
api('init').then(data=>{
    outputs(data.outputs)
    libraryTools(data.tools)
    devices(data.adapters)
    benchmarks(()=>selected,data.games)
    games=data.games
    records=data.records||{}
    selected=games.find(game=>game.project===data.preferred)||games[0]
    $('language').value=data.language
    bindAdapter(data.module,()=>selected,(games,changed)=>{
        if(changed)devices(games)
        buttons()
    })
    translate()
    refresh()
}).catch(disconnected)
