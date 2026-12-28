import {state as S,act,$,api,emit,on,debounce,guard,textOf,modified,log,ext,demo,toast} from './core.js'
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
    try {JSON.parse(textOf(t))}
    catch(e){
        const before=textOf(t).slice(0,+(e.message.match(/position (\d+)/)?.[1]||0))
        items.push({message:e.message,path:t.path,line:before.split('\n').length,
            column:before.length-before.lastIndexOf('\n'),severity:'error',source:'JSON'})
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
const jsonSoon=debounce(syntax,380)
export function diagnostics() {
    Object.assign(act,{issues,diagnose,diagnoseSoon:soon})
    on('change',t=>{
        if(t.kind==='script'||t.path==='bid.mod'){generation++;soon()}
        else jsonSoon(t)
    })
    on('closed',t=>{
        if(sets.has(t.path))issues(t.path,[])
        if(t.kind==='script'||t.path==='bid.mod'){generation++;soon()}
    })
    on('active',t=>{
        if(t?.kind==='script'&&t.editable)soon()
        syntax(t)
    })
    soon()
}
