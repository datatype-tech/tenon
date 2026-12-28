import {$,state as S,act,el,span,btn,icon,api,request,toast,log,emit,on,base,dir,file,guard,blank,setting,timeout,demo,modified} from './core.js'
import {menu,chooser} from './dialogs.js'
import {debugOptions,debugSetup} from './debug.js'

const targets={video:'影片导出',preview:'试玩',check:'检查工程',web:'Web',linux:'Linux',windows:'Windows',all:'全平台',doctor:'环境检查',
    imports:'重新导入','linux-live':'Linux 轻量版','linux-arm64':'Linux ARM64'}
let tab,frame,origin,last,level,session=0
function control() {
    const working=S.job?.state==='working'
    $('stop').disabled=!S.playing&&!working
    $('pause').disabled=$('step').disabled=!S.playing||!frame
    $('run').disabled=working
    $('run').querySelector('span').textContent=working?'构建中':S.playing?'重启':'运行'
    $('run').classList.toggle('running',!!(working||S.playing))
    $('run').querySelector('svg').replaceWith(icon(working?'LoaderCircle':S.playing?'RotateCw':'Play',14))
    if(working){
        const frames=S.job.total?' '+S.job.current+'/'+S.job.total+' 帧':''
        const label=(targets[S.job.target]||S.job.target)+frames+' · '+(S.job.seconds||0).toFixed(1)+' s'
        $('message').textContent=label
        if($('job-time'))$('job-time').textContent=label
    }
}
function player(message) {
    if(!tab){
        last=S.tab
        tab={path:'游戏试玩',kind:'player',mode:'visual'}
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
function connect(url,id) {
    if(id!==session)return
    const target=new URL(url,location.href)
    const debug=debugOptions()
    target.searchParams.set('renderer',S.settings.output)
    target.searchParams.set('editor','1')
    if(S.settings.rays!=='project')target.searchParams.set('rays',S.settings.rays)
    if(S.settings.playAA!=='project')target.searchParams.set('aa',S.settings.playAA)
    if(debug.mode!=='off'&&debug.rule)target.searchParams.set(debug.mode,debug.rule)
    if(debug.demo)target.searchParams.set('demo','1')
    if(debug.stats)target.searchParams.set('debug','1')
    origin=target.origin
    frame=el('iframe')
    frame.title='Tenon · '+S.project.title
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-pointer-lock allow-downloads')
    frame.allow='autoplay; fullscreen; gamepad; cross-origin-isolated'
    frame.src=target.href
    $('game').replaceChildren(frame)
    S.playing=true;S.stats=null;S.samples=[];emit('connected')
    if(S.tab?.kind==='script')act.activate(S.tab)
    control();act.drawInspector()
    log(demo?'正在载入工程资源 · '+(level||(S.project.motion?'排练场':'子午庭')):'正在启动游戏 · '+S.settings.output,'info','Player')
}
export function send(action){
    if(!frame)return
    if($('game').hidden&&tab)act.activate(tab)
    const keepFocus=S.tab!==tab
    frame.contentWindow.postMessage({tenon:'editor',action,keepFocus},origin)
    if(!keepFocus)frame.focus()
}
async function stop() {
    session++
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
        else if(!active&&S.tab?.kind==='script')act.activate(S.tab)
    }
    control();act.metrics()
}
function report(job) {
    const text=job.log||''
    if(S.job?.id===job.id&&text===S.job.log)return
    const suffix=S.job?.id===job.id&&text.startsWith(S.job.log)?text.slice(S.job.log.length):text
    if(suffix.trim())log(suffix.trim(),job.state==='error'?'error':'info','Build')
}
async function track(job,id,own=true) {
    let data
    while(id===session) {
        report(job);S.job=job;control()
        if(job.state!=='working')break
        await timeout(620)
        data=await request('/state')
        if(job.id!==data.job.id)return
        job=data.job
    }
    if(id!==session)return
    const label=targets[job.target]||job.target
    $('message').textContent=label+' · '+({done:'完成',cancelled:'已取消',error:'失败'}[job.state]||'')
    emit('job',job)
    if(!own)return
    if(job.state!=='done'){
        if(tab)await stop()
        if(job.state==='error'){
            act.dock('console');throw Error(label+'失败，请查看控制台')
        }
        return
    }
    log(label+'完成 · '+job.seconds+' s','info','Build')
    if(job.target==='preview'){
        const result=await api('runtime',{id:job.id})
        connect(result.url,id)
    }else{
        if(job.target==='imports')await act.refresh()
        const row=data?.releases?.find(r=>r.id===job.id)
        if(row)act.products(row);else toast(label+'完成')
    }
}
export async function run(target='preview',extra={}) {
    if(S.job?.state==='working')return toast('已有任务正在进行')
    if(demo&&target!=='preview')return act.localNotice()
    if(target==='preview'&&!act.validRule()){act.side('debug');return toast('请先修正脚本检查点条件','error')}
    if(S.playing||tab)await stop()
    if(!await act.save(true))return
    level=extra.level
    if(demo){
        level=level||(S.project.meridian||S.project.motion?'':S.tab?.kind==='scene'?S.tab.path:S.scene?.path||
            [...S.files.values()].find(f=>f.kind==='scene')?.path)
        if(!level&&!S.project.meridian&&!S.project.motion)return toast('请在 assets 目录中创建关卡。本机 SDK 可以编译该项目。','error')
    }
    if(level&&(!level.startsWith('assets/')||file(level)?.kind!=='scene'))throw Error('请先打开 assets 下的关卡')
    const id=++session
    if(target==='preview')player(demo?'载入工程资源':level?'正在构建关卡预览 · '+base(level):'正在编译 WebGPU 游戏')
    else act.dock('console')
    if(demo||level){
        log(level?'关卡试玩 · 内置环绕相机，A/D 环绕，W/S 推拉，空格自动环绕，R 复位。此模式不执行自定义脚本。':
            S.project.motion?'使用当前场景和动画图。A 行走、D 奔跑、空格跳跃、W/S 环绕。修改 Bid 后请在 SDK 中编译。':
            '使用当前 assets/ 与子午庭的预编译脚本。编译修改后的 Bid 请用本机 SDK。')
        if(demo)return connect(S.project.runtime,id)
    }
    try {
        const info=await request('/run',{target,...extra})
        return await track(info.job,id)
    } catch(e){
        if(id===session&&tab)await stop()
        throw e
    }
}
function playLevel(){
    const current=tab&&S.tab===tab&&level?level:S.tab?.kind==='scene'?S.tab.path:S.scene?.path
    if(current&&file(current))return run('preview',{level:current})
    chooser('单独试玩关卡',q=>[...S.files.values()].filter(f=>f.kind==='scene'&&f.path.startsWith('assets/')&&f.path.includes(q))
        .map(f=>({label:base(f.path),detail:dir(f.path),icon:'Box',run:()=>run('preview',{level:f.path})})),'查找场景')
}
function playOptions(){
    menu($('run-options'),[
        ['Play',demo?'使用当前资源试玩':'保存并运行',()=>run(),'F5'],
        ['Aperture','单独试玩当前关卡',playLevel,'Ctrl F5'],
        ['Bug','调试选项',()=>act.side('debug')],['Activity','调试面板',frame?()=>send('stats'):null,'F3'],
        ['Download','导出运行轨迹',frame?()=>send('trace'):null],
        null,['CircleCheck','检查 Bid',()=>act.diagnose(true)],['Hammer','检查 Web 目标',()=>run('check',{platform:'web'})],
        ['ExternalLink','独立窗口试玩',frame&&!demo?()=>window.open(frame.src,'_blank','noopener'):null]])
}
export function play(){
    Object.assign(act,{run,stop,send,playLevel})
    debugSetup()
    $('run').onclick=guard(()=>tab&&level?playLevel():run());$('run-options').onclick=playOptions
    $('pause').onclick=()=>send('freeze');$('step').onclick=()=>send('frame')
    $('stop').onclick=guard(stop)
    addEventListener('message',e=>{
        if(!frame||e.source!==frame.contentWindow||e.origin!==origin||e.data?.tenon!=='player')return
        const {type,value}=e.data
        if(demo&&type==='assets'){
            e.source.postMessage({tenon:'editor',action:'assets',level,motion:S.project.motion,entries:act.playAssets()},origin)
            return
        }
        if(type==='stats'&&value&&typeof value==='object'){
            S.stats=value
            $('pause').setAttribute('aria-pressed',!!value.paused)
            $('pause').replaceChildren(icon(value.paused?'Play':'Pause',14))
            act.metrics();emit('stats',value)
        }else if(type==='sample'&&value&&typeof value==='object') {
            S.samples.push(value)
            if(S.samples.length>240)S.samples.shift()
            emit('sample',value)
        }else if(type==='command'&&['stop','run'].includes(value))guard(value==='run'&&level?playLevel:act[value])()
        else if(['error','warn','log'].includes(type))log(String(value).slice(0,8192),type==='warn'?'warning':type,'Player')
    })
    if(!demo)guard(async()=>{
        const {job}=await request('/state')
        if(job.state==='working'&&!S.job)await track(job,session,false)
    })()
}
