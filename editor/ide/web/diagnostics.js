import {state as S,act,$,api,emit,on,debounce,guard,textOf,modified,log,ext,demo,toast} from './core.js'
import {readNavigation} from './route-client.js'
import {parseGraphics} from './graphics-data.js'
import {parseHud} from './hud-data.js'
import {readAsset} from './surface-asset.js'
import {parseControls} from './controls-data.js'
import {decode} from './timeline-format.js'
import {readMotion,bindingProblems} from './motion-data.js'
import {markers} from './editor.js'

const sets=new Map()
let generation=0,scheduled=false,running=false
export function issues(name,items) {
    sets.set(name,items)
    S.issues=[...sets.values()].flat()
    const count=S.issues.filter(i=>i.severity!=='note').length
    $('count').textContent=count
    $('issues-button').querySelector('span').textContent=count
    $('issues-button').style.color=count?'var(--red)':''
    for(const t of S.tabs)markers(t,S.issues)
    emit('problems')
}
function syntax(t) {
    if(!t?.editable||!['json','tnam','tnpf','tnav','gltf'].includes(ext(t.path)))return
    const items=[]
    const motion=t.kind==='motion'
    const text=textOf(t)
    try {
        if(motion)items.push(...bindingProblems(t,readMotion(text),text))
        else if(t.kind==='timeline')decode(text)
        else if(t.kind==='material')readAsset(text,t.path)
        else if(t.kind==='nav')readNavigation(text)
        else if(t.kind==='graphics')parseGraphics(text)
        else if(t.kind==='hud')parseHud(text)
        else if(t.kind==='controls')parseControls(text)
        else JSON.parse(text)
    }
    catch(e){
        const before=textOf(t).slice(0,e.offset??+(e.message.match(/position (\d+)/)?.[1]||0))
        items.push({message:e.message,path:t.path,line:before.split('\n').length,
            column:before.length-before.lastIndexOf('\n'),severity:'error',source:t.kind==='nav'?'导航':motion?'动画图':t.kind==='timeline'?'时间轴':t.kind==='controls'?'操作设置':t.kind==='hud'?'游戏界面':t.kind==='graphics'?'画质设置':t.kind==='material'?'材质':'JSON'})
    }
    issues(t.path,items)
}
async function diagnose(force=false) {
    if(demo){if(force)act.localNotice();return}
    if(!force&&!S.settings.check)return
    if(running){scheduled=true;return}
    running=true
    const current=++generation
    const path=S.tab?.kind==='script'&&!S.tab.path.startsWith('$sdk/')?S.tab.path:'main.bid'
    const files=modified().filter(t=>t.kind==='script'||t.path==='bid.mod').map(t=>({path:t.path,text:textOf(t)}))
    $('message').textContent='正在检查 Bid…'
    try {
        const result=await api('check',{files,path})
        if(current!==generation)return
        issues('Bid',result.issues)
        $('message').textContent=result.ok?'Bid 检查通过':'Bid 检查发现问题'
        if(force){
            log(result.log||'检查通过 · '+path,result.ok?'info':'error','Bid')
            if(!result.ok)act.dock('problems')
            else toast('Bid 检查通过')
        }
    } catch(e) {
        $('message').textContent='无法启动 Bid 检查'
        log(e.message,'error','Bid')
        if(force)throw e
    } finally {
        running=false
        if(scheduled){scheduled=false;soon()}
    }
}
const soon=debounce(guard(()=>diagnose()),650)
const timers=new WeakMap()
function jsonSoon(t){
    clearTimeout(timers.get(t))
    timers.set(t,setTimeout(()=>syntax(t),380))
}
export function diagnostics() {
    Object.assign(act,{issues,diagnose,diagnoseSoon:soon})
    on('change',t=>{
        if(t.kind==='script'||t.path==='bid.mod'){generation++;soon()}
        else jsonSoon(t)
    })
    on('binding',syntax)
    on('closed',t=>{
        clearTimeout(timers.get(t))
        if(sets.has(t.path))issues(t.path,[])
        if(t.kind==='script'||t.path==='bid.mod'){generation++;soon()}
    })
    on('active',t=>{
        if(t?.kind==='script'&&t.editable)soon()
        syntax(t)
    })
    soon()
}
