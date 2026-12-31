import {tr,$,state as S,act,el,span,btn,icon,api,request,toast,log,emit,on,base,dir,file,guard,blank,setting,timeout,demo,modified} from './core.js'
import {prepareSource} from './source-session.js'
import {playOptions,drawPause} from './play-menu.js'
import {chooser} from './dialogs.js'
import {cards} from './hub-text.js'
import {debugSetup} from './debug.js'
import {playerFrame,gameAddress} from './play-window.js'
import {peerOptions,closePeers,multiplayer,peerMessage,broadcastRules} from './peers.js'
import {drawControl,targets} from './play-control.js'
let tab,frame,origin,last,level,walk,session=0
function player(message) {
    if(!tab){
        last=S.tab
        tab={path:tr('游戏试玩','Play game'),kind:'player',mode:'visual'}
        S.tabs.push(tab)
    }
    act.activate(tab)
    const screen=el('div','stack')
    screen.id='player-wait'
    const info=blank('LoaderCircle',message,'')
    const clock=span('','small muted')
    clock.id='job-time'
    info.append(clock,el('div','progress'))
    screen.append(info)
    $('game').replaceChildren(screen)
}
function activate(next){
    frame=next
    S.playing=true;S.stats=null;S.samples=[];S.lastStop=null;emit('connected')
    if(['script','logic','behavior','abilities'].includes(S.tab?.kind))act.activate(S.tab)
    drawControl(frame);act.drawInspector()
}
function connect(url,id,peers,key) {
    if(id!==session)return key?closePeers(key):undefined
    const target=gameAddress(url)
    origin=target.origin
    if(peers)multiplayer(target,key,peers,activate)
    else{
        $('game').replaceChildren(playerFrame(target))
        activate($('game').firstElementChild)
    }
    log(demo?tr('正在载入工程资源 · ','Loading assets · ')+(level||cards[S.project.preset]?.[1]||(S.project.motion?tr('排练场','Rehearsal'):tr('子午庭',
        'Meridian'))):tr('正在启动游戏 · ','Starting game · ')+S.settings.output,'info','Player')
}
function postSource(info){if(!broadcastRules(info))frame?.contentWindow.postMessage({tenon:'editor',...info},origin)}
export function send(action){
    if(S.hold&&action==='freeze')return act.resume()
    if(S.hold&&action==='frame')return toast(tr('源码已暂停 · F10 执行下一条语句，F6 继续','Paused · F10 steps forward, F6 resumes'))
    if(!frame)return
    if($('game').hidden&&tab)act.activate(tab)
    const keepFocus=S.tab!==tab
    frame.contentWindow.postMessage({tenon:'editor',action,keepFocus},origin)
    if(!keepFocus)frame.focus()
}
async function stop() {
    session++
    const closing=closePeers()
    S.playing=false;emit('stopped')
    if(S.job?.state==='working'){
        const info=await request('/cancel',{id:S.job.id})
        S.job=info.job
        guard(track)(info.job,session,false)
    }
    frame=null;origin=null
    $('game').replaceChildren()
    if(tab){
        const active=S.tab===tab
        await act.close(tab,true);tab=null
        if(active&&last&&S.tabs.includes(last))act.activate(last)
        else if(!active&&['script','logic','behavior','abilities'].includes(S.tab?.kind))act.activate(S.tab)
    }
    drawControl(frame);act.metrics()
    await closing
}
function report(job) {
    const text=job.log||''
    if(S.job?.id===job.id&&text===S.job.log)return
    const suffix=S.job?.id===job.id&&text.startsWith(S.job.log)?text.slice(S.job.log.length):text
    if(suffix.trim())log(suffix.trim(),job.state==='error'?'error':'info','Build')
}
async function track(job,id,own=true,peers) {
    let data
    while(id===session) {
        report(job);S.job=job;drawControl(frame)
        if(job.state!=='working')break
        await timeout(620)
        data=await request('/state')
        if(job.id!==data.job.id)return
        job=data.job
    }
    if(id!==session)return
    const label=targets[job.target]||job.target
    $('message').textContent=label+' · '+({done:tr('完成','Done'),cancelled:tr('已取消','Canceled'),error:tr('失败','Failed')}[job.state]||'')
    emit('job',job)
    if(!own)return
    if(job.state!=='done'){
        if(tab)await stop()
        if(job.state==='error'){
            act.dock('console');throw Error(label+tr('失败，请查看控制台','Failed. See Console.'))
        }
        return
    }
    log(label+tr('完成 · ','Complete · ')+job.seconds+' s','info','Build')
    if(job.target==='preview'){
        const result=await api('runtime',{id:job.id,peers})
        await connect(result.url,id,peers,result.session)
    }else{
        if(job.target==='imports')await act.refresh()
        const row=data?.releases?.find(r=>r.id===job.id)
        if(row)act.products(row);else toast(label+tr('完成','Done'))
    }
}
export async function run(target='preview',extra={}) {
    if(S.job?.state==='working')return toast(tr('已有任务正在进行','Another job is running'))
    if(demo&&target!=='preview')return act.localNotice()
    if(target==='preview'&&!act.validRule()){act.side('debug');return toast(tr('请先修正脚本检查点条件','Fix the checkpoint expression first'),'error')}
    const {peers,...build}=extra
    if(S.playing||tab)await stop()
    if(target!=='patch'&&!await act.saveForBuild(target))return
    level=extra.level;walk=extra.walk
    if(demo){
        level=level||(S.project.preset||S.project.meridian||S.project.motion?'':S.tab?.kind==='scene'?S.tab.path:S.scene?.path||
            [...S.files.values()].find(f=>f.kind==='scene')?.path)
        if(!level&&!S.project.preset&&!S.project.meridian&&!S.project.motion)return toast(tr('请在 assets 目录中创建关卡。本机 SDK 可以编译该项目。','Create a level in assets. You can compile this project with the local SDK.'),'error')
    }
    if(level&&(!level.startsWith('assets/')||file(level)?.kind!=='scene'))throw Error(tr('请先打开 assets 下的关卡','Open a level in assets first'))
    if(target==='preview'&&!demo&&!level){
        const lines=await prepareSource()
        if(lines)build.lines=lines
    }
    const id=++session
    if(target==='preview')player(demo?tr('载入工程资源','Loading assets'):level?tr('正在构建关卡预览 · ','Building level preview · ')+base(level):tr('正在编译 WebGPU 游戏','Compiling WebGPU game'))
    else act.dock('console')
    if(demo||level){
        log(walk?tr('第一人称试玩 · WASD 移动，拖动视角，空格跳跃，R 复位。使用场景碰撞体，不执行项目脚本。','First person · WASD to move, drag to look, Space to jump, R to reset. Uses scene colliders without running project scripts.'):
            level?tr('关卡试玩 · 内置环绕相机，A/D 环绕，W/S 推拉，空格自动环绕，R 复位。此模式不执行自定义脚本。','Level preview · A/D orbits, W/S zooms, Space toggles auto orbit, R resets. Custom scripts are disabled.'):
            S.project.preset==='coop'?tr('在线试玩由本地搭档加入。联机请导出工程，在本机 SDK 中启动房间。','A local partner joins this preview. For online play, export the project and host a room with the local SDK.'):
            S.project.preset?tr('使用「','Playing ')+cards[S.project.preset][1]+tr('」预编译脚本和当前工程资源。修改 Bid 后请在本机 SDK 中编译。',' with precompiled scripts and current assets. Use the local SDK to compile Bid changes.'):
            S.project.motion?tr('使用当前场景和动画图。A 行走、D 奔跑、空格跳跃、W/S 环绕。修改 Bid 后请在 SDK 中编译。','Playing the current scene and animation graph. A walks, D runs, Space jumps, W/S orbits. Use the SDK to compile Bid changes.'):
            tr('使用当前 assets/ 与子午庭的预编译脚本。编译修改后的 Bid 请用本机 SDK。','Playing Meridian with your assets and precompiled scripts. Use the local SDK to compile Bid changes.'))
    }
    try {
        if(demo){
            await act.readyItems()
            if(id===session)return connect(S.project.runtime,id)
            return
        }
        const info=await request('/run',{target,...build})
        return await track(info.job,id,true,peers)
    } catch(e){
        if(id===session&&tab)await stop()
        throw e
    }
}
function playLevel(start){
    const mode=start===true?{walk:{}}:{}
    const current=tab&&S.tab===tab&&level?level:S.tab?.kind==='scene'?S.tab.path:S.scene?.path
    if(current&&file(current))return run('preview',{level:current,...mode})
    chooser(tr('单独试玩关卡','Play level only'),q=>[...S.files.values()].filter(f=>f.kind==='scene'&&f.path.startsWith('assets/')&&f.path.includes(q))
        .map(f=>({label:base(f.path),detail:dir(f.path),icon:'Box',run:()=>run('preview',{level:f.path,...mode})})),tr('查找场景','Find scene'))
}
function restart(){return tab&&level?run('preview',{level,walk}):run('preview',{peers:peerOptions()})}
export function play(){
    Object.assign(act,{run,stop,send,postSource,playLevel,restart})
    debugSetup()
    on('suspended',drawPause)
    $('run').onclick=guard(restart);$('run-options').onclick=playOptions
    $('pause').onclick=()=>send('freeze');$('step').onclick=()=>S.hold?act.resume(true):send('frame')
    $('stop').onclick=guard(stop)
    addEventListener('message',e=>{
        if(!frame||e.origin!==origin||e.data?.tenon!=='player')return
        peerMessage(e,e.source===frame.contentWindow)
        if(e.source!==frame.contentWindow)return
        const {type,value}=e.data
        if(type==='world'&&!demo)return emit('world',value)
        if(['statement','continued','step-key','rejected'].includes(type))return act.sourceMessage(type,value)
        if(demo&&type==='assets'){
            e.source.postMessage({tenon:'editor',action:'assets',level,walk,preset:S.project.preset,motion:S.project.motion,entries:act.playAssets()},origin)
            return
        }
        if(type==='stats'&&value&&typeof value==='object'){
            S.stats=value
            drawPause()
            act.metrics();emit('stats',value)
        }else if(type==='sample'&&value&&typeof value==='object') {
            S.samples.push(value)
            if(S.samples.length>240)S.samples.shift()
            emit('sample',value)
        }else if(type==='command'&&['stop','run'].includes(value))guard(value==='run'?restart:stop)()
        else if(['error','warn','log'].includes(type))log(String(value).slice(0,8192),type==='warn'?'warning':type,'Player')
    })
    if(!demo)guard(async()=>{
        const {job}=await request('/state')
        if(job.state==='working'&&!S.job)await track(job,session,false)
    })()
}
