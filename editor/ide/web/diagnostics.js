import {tr,state as S,act,$,api,emit,on,debounce,guard,textOf,modified,log,ext,demo,toast,source} from './core.js'
import {readTerrain} from './land-data.js'
import {readPhysics} from './physics-data.js'
import {readEffect} from './fx-data.js'
import {readMatch} from './match-data.js'
import {readRig} from './rig-data.js'
import {readNavigation} from './route-client.js'
import {preflight,managed} from './preflight.js'
import {readAsset} from './surface-asset.js'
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
function settings(){
    const found=preflight(S.files,source)
    issues('settings',found)
    return found.length===0
}
async function saveForBuild(target){
    if(!['imports','doctor'].includes(target)&&!settings()){
        act.dock('problems')
        toast(tr('请先修复工程配置','Fix the project settings first'),'error')
        return false
    }
    return act.save(true)
}
function syntax(t) {
    if(managed(t?.path))return settings()
    if(!t?.editable||!['json','tnam','tnpf','tnav','tnfx','gltf'].includes(ext(t.path)))return
    const items=[]
    const motion=t.kind==='motion'
    const text=textOf(t)
    try {
        if(motion)items.push(...bindingProblems(t,readMotion(text),text))
        else if(t.kind==='timeline')decode(text)
        else if(t.kind==='match')readMatch(text)
        else if(t.kind==='rig')readRig(text)
        else if(t.kind==='terrain')readTerrain(text)
        else if(t.kind==='physics')readPhysics(text)
        else if(t.kind==='effect')readEffect(text)
        else if(t.kind==='material')readAsset(text,t.path,source)
        else if(t.kind==='nav')readNavigation(text)
        else JSON.parse(text)
    }
    catch(e){
        const before=textOf(t).slice(0,e.offset??+(e.message.match(/position (\d+)/)?.[1]||0))
        items.push({message:e.message,path:t.path,line:before.split('\n').length,
            column:before.length-before.lastIndexOf('\n'),severity:'error',source:t.kind==='nav'?tr('导航','Navigation'):motion?tr('动画图',
                'Animation graph'):t.kind==='timeline'?tr('时间轴','Timeline'):t.kind==='material'?tr('材质',
                'Material'):t.kind==='match'?tr('动作匹配','Motion matching'):t.kind==='rig'?tr('骨骼控制','Rig'):t.kind==='terrain'?tr('地形',
                'Terrain'):t.kind==='physics'?tr('物理资产','Physics asset'):t.kind==='effect'?tr('粒子系统','Particle system'):'JSON'})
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
    $('message').textContent=tr('正在检查 Bid…','Checking Bid…')
    try {
        const result=await api('check',{files,path})
        if(current!==generation)return
        issues('Bid',result.issues)
        $('message').textContent=result.ok?tr('Bid 检查通过','Bid checks passed'):tr('Bid 检查发现问题','Bid issues found')
        if(force){
            log(result.log||tr('检查通过 · ','Passed · ')+path,result.ok?'info':'error','Bid')
            if(!result.ok)act.dock('problems')
            else toast(tr('Bid 检查通过','Bid checks passed'))
        }
    } catch(e) {
        $('message').textContent=tr('无法启动 Bid 检查','Unable to start Bid checks')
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
    Object.assign(act,{issues,diagnose,diagnoseSoon:soon,saveForBuild,checkSettings:settings})
    on('index',settings)
    on('change',t=>{
        if(t.kind==='script'||t.path==='bid.mod'){generation++;soon()}
        else jsonSoon(t)
    })
    on('binding',syntax)
    on('closed',t=>{
        clearTimeout(timers.get(t))
        if(managed(t.path))settings()
        if(sets.has(t.path))issues(t.path,[])
        if(t.kind==='script'||t.path==='bid.mod'){generation++;soon()}
    })
    on('active',t=>{
        if(t?.kind==='script'&&t.editable)soon()
        syntax(t)
    })
    soon()
}
