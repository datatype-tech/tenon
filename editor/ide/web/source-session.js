// The session owns a snapshot of each compiled source. A subsequent edit
// must never send a different source location to the suspended player.
import {act,state as S,setting,emit,toast,on,demo,source,log,guard,phone} from './core.js'
import {keyOf,locate,plan} from './bid-statements.js'

let session
function rules() { return S.debug?.statements||[] }
export function resolved(path,items){
    const map=new Map()
    for(const rule of rules())if(rule.path===path){
        const p=locate(rule,items)
        if(p)map.set(p.from,rule)
    }
    return map
}
export function visibleStop(path,text){
    return S.hold?.path===path&&text===session?.sources.get(path)?S.hold:null
}
export function liveRule(rule){
    if(!session||session.sources.get(rule.path)!==source(rule.path))return
    const p=locate(rule)
    const id=p&&session.ids.get(keyOf(p))
    if(id)return [id,rule.watch,rule.skip]
}
function update(){
    setting('debug',S.debug)
    if(session&&S.playing)act.postSource({action:'statements',settings:rules().map(liveRule).filter(Boolean)})
    emit('breakpoints')
}
export function remove(rule){
    S.debug.statements=rules().filter(r=>r!==rule)
    update()
}
export function set(site,watch=false,skip=0,values=[],old){
    if(!old&&rules().length>=128)throw Error('每个工程最多设置 128 个源码断点')
    const rule={...site,watch,skip,values}
    S.debug.statements=[...rules().filter(r=>r!==old),rule].sort((a,b)=>a.path.localeCompare(b.path)||a.from-b.from)
    update()
    const compiled=session?.lines.stops.find(row=>row[0]===liveRule(rule)?.[0])
    const restart=S.playing&&(!liveRule(rule)||JSON.stringify(compiled?.[3]||[])!==JSON.stringify(values))
    toast((watch?'观察':'断点')+' · '+site.path+':'+site.line+(restart?' · 重新运行后全部生效':''))
}
export function toggle(site,watch=false,edit=false){
    const old=resolved(site.path).get(site.from)
    if(edit)return act.lineOptions(site,old)
    if(old?.watch===watch){remove(old);toast('已取消 · '+site.path+':'+site.line);return}
    set(site,watch,old?.skip,old?.values,old)
}

export async function prepareSource(){
    session=null
    S.hold=S.lastStop=null
    if(!demo&&rules().length){
        session=await plan(rules())
        return session.lines
    }
}
export function resume(step=false){
    if(!S.hold)return toast('请先停在 Bid 源码断点上')
    act.postSource({action:step?'next':'continue',token:S.hold.serial})
}
async function receive({id,values,visit,pause,serial}){
    const site=session?.sites[id]
    if(!site||!Number.isInteger(serial)||!values||typeof values!=='object')return
    const record={...site,values,visit,serial,pause}
    S.lastStop=record
    if(pause){
        S.hold=record
        log('暂停 · '+site.path+':'+site.line+'  '+site.owner+'()','info','Debug')
        emit('suspended')
        if(source(site.path)!==session.sources.get(site.path)){
            toast('草稿已改变 · 暂停在编译时的 '+site.path+':'+site.line)
            act.side('debug')
        }else{
            await act.goto(site.path,site.line,site.column)
            if(S.hold===record)act.side('debug',!phone())
        }
    }
    emit('statement',record)
}
export function installSource(){
    if(!Array.isArray(S.debug.statements))S.debug.statements=[]
    const incoming=guard(receive)
    Object.assign(act,{sourceMessage(type,value){
        if(type==='statement'&&session)return incoming(value)
        if(type==='continued'&&S.hold?.serial===value){S.hold=null;emit('suspended')}
    },resume})
    on('stopped',()=>{
        session=null
        S.hold=S.lastStop=null
        emit('suspended')
    })
}
