import {tr,$,state as S,act,on,icon,span,guard,textOf,dirty,toast} from './core.js'
import {depart,join,owned,reserve,release,settle,tick} from './shared-session.js'
import {openWindow} from './shared-window.js'

function target(s,again){
    const reversed=new Map()
    const actions=s.events.filter(e=>e.author===s.mine)
    for(const event of actions)reversed.set(event.version,event.undo?!reversed.get(event.undo):false)
    return actions.findLast(e=>e.available&&reversed.get(e.version)===again)
}

function canSharedUndo(t,again){
    const s=t.coedit
    if(!s||owned(s)||s.clash)return false
    return !again&&textOf(t)!==s.anchor||!!target(s,again)
}

/** An inverse edit is itself a transaction. Reapplying it is the shared redo operation. */
async function sharedUndo(t,again=false,version){
    if(t.fields?.size)throw Error(tr('请先应用或重置检查器中待提交的属性','Apply or reset pending inspector values first'))
    const s=await settle(t)
    const action=version??target(s,again)?.version
    if(!action)return toast(again?tr('没有可重做的共享修改','No shared changes to redo'):tr('没有可撤回的共享修改','No shared changes to undo'))
    await tick(t,'undo',{target:action})
}

function badge(){
    const t=S.tab,s=t?.coedit,node=$('shared')
    node.hidden=!t?.editable
    if(node.hidden)return
    const state=s?.error?tr('断线','Offline'):s?.clash?tr('待合并','Merge needed'):owned(s)?tr('已锁定','Locked'):s?.owner?tr('独占','Exclusive'):''
    const label=s?[s.users.length+tr(' 人',' online'),state].filter(Boolean).join(' · '):tr('实时协作','Live editing')
    node.classList.toggle('active',!!s)
    node.classList.toggle('attention',!!(s?.error||s?.clash))
    node.title=tr('实时协作 · ','Live editing · ')+t.path
    node.replaceChildren(icon(s?.owner?'Lock':'Radio',14),span(label))
}

function coedit(){
    const t=S.tab
    if(!t?.editable||!t.cm)throw Error(tr('请先打开工程中的文本、脚本或场景文件','Open a text file, script or scene first'))
    return openWindow(t,{join,depart,sharedUndo})
}

export function start(){
    Object.assign(act,{coedit,sharedUndo,canSharedUndo,coeditTick:tick,reserveShared:reserve,releaseShared:release})
    $('shared').onclick=guard(coedit)
    on('active',badge)
    on('shared',t=>{if(t===S.tab)badge()})
    for(const key of ['change','fields'])on(key,t=>t.coedit?.soon())
    on('closed',t=>depart(t))
    on('saved',tabs=>{for(const t of tabs)if(!dirty(t))t.coedit?.soon()})
    document.addEventListener('visibilitychange',()=>{
        if(!document.hidden)for(const t of S.tabs)t.coedit?.soon()
    })
    window.addEventListener('pagehide',event=>{
        if(event.persisted)return
        for(const t of S.tabs){
            const s=t.coedit
            if(!s)continue
            const body=JSON.stringify({op:'leave',key:s.key,path:s.path})
            navigator.sendBeacon('api/coedit',new Blob([body],{type:'application/json'}))
        }
    })
    badge()
}
