/** The session owns a snapshot of each compiled source. A subsequent edit
 * must never send a different source location to the suspended player. */
import {tr,act,state as S,setting,emit,toast,on,demo,source,log,guard,phone} from './core.js'
import {atCursor,keyOf,locate,plan} from './bid-statements.js'
import {comparison} from './source-condition.js'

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
    if(!id)return
    const fields=session.lines.stops.find(row=>row[0]===id)?.[3]||[]
    if(rule.condition&&JSON.stringify(fields)!==JSON.stringify(rule.values))return
    return [id,rule.watch,rule.skip,comparison(rule.condition,rule.values)]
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
export function set(site,watch=false,skip=0,values=[],old,condition=old?.condition||''){
    if(!old&&rules().length>=128)throw Error(tr('每个工程最多设置 128 个源码断点','Each project supports up to 128 source breakpoints'))
    const rule={...site,watch,skip,values,condition}
    S.debug.statements=[...rules().filter(r=>r!==old),rule].sort((a,b)=>a.path.localeCompare(b.path)||a.from-b.from)
    update()
    const compiled=session?.lines.stops.find(row=>row[0]===liveRule(rule)?.[0])
    const restart=S.playing&&(!liveRule(rule)||JSON.stringify(compiled?.[3]||[])!==JSON.stringify(values))
    toast((watch?tr('观察','Watch'):tr('断点','Breakpoint'))+' · '+site.path+':'+site.line+(restart?tr(' · 重新运行后全部生效',' · Restart to apply all changes'):''))
}
export function toggle(site,watch=false,edit=false){
    const old=resolved(site.path).get(site.from)
    if(edit)return act.lineOptions(site,old)
    if(old?.watch===watch){remove(old);toast(tr('已取消 · ','Canceled · ')+site.path+':'+site.line);return}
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
function proceed(action,id){
    const p=S.hold
    if(p.changes.size&&!visibleStop(p.path,source(p.path)))
        return toast(tr('源码已更改 · 请先撤销待写入的值，或重新启动试玩','Source changed. Revert pending edits or restart playback.'))
    act.postSource({action,id,token:p.serial,edits:[...p.changes.values()]})
}
export function resume(step=false){
    if(!S.hold)return toast(tr('请先停在 Bid 源码断点上','Pause at a Bid source breakpoint first'))
    const action=step===true?'next':step||'continue'
    proceed(action)
}
function runToCursor(){
    if(!S.hold||!session)return toast(tr('请先停在 Bid 源码断点上','Pause at a Bid source breakpoint first'))
    const {cm,path}=S.tab||{}
    if(!cm||source(path)!==session.sources.get(path))return toast(tr('请在已编译的 Bid 源码中选择语句','Select a statement in compiled Bid code'))
    const at=cm.selection.main.head
    const site=atCursor(path,cm.doc.lineAt(at).number,at)
    const id=site&&session.ids.get(keyOf(site))
    if(!id)return toast(tr('请将光标移到可设断点的语句上','Place the cursor on a statement that supports breakpoints'))
    proceed('until',id)
}
async function receive({id,values,visit,pause,serial,stackIds,depth}){
    const site=session?.sites[id]
    if(!site||!Number.isInteger(serial)||!values||typeof values!=='object')return
    if(!Array.isArray(stackIds)||stackIds[0]!==id||stackIds.length>64||!Number.isInteger(depth))return
    const stack=stackIds.map(idx=>Number.isInteger(idx)?session.sites[idx]:null).filter(Boolean)
    const fields=pause?session.lines.stops.find(row=>row[0]===id)?.[3]||[]:[]
    const writable=new Map(fields.filter(([, ,write])=>write===true).map(([key,kind])=>[key,kind]))
    const record={...site,values,visit,serial,pause,stack,depth,writable,changes:new Map()}
    S.lastStop=record
    if(pause){
        S.hold=record
        log(tr('暂停 · ','Paused · ')+site.path+':'+site.line+'  '+site.owner+'()','info','Debug')
        emit('suspended')
        if(source(site.path)!==session.sources.get(site.path)){
            toast(tr('草稿已改变 · 暂停在编译时的 ','Draft changed · Paused in compiled ')+site.path+':'+site.line)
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
        if(type==='step-key'&&S.hold&&value?.serial===S.hold.serial&&
            ['continue','next','out','over'].includes(value.mode))return resume(value.mode)
        if(type==='rejected'&&S.hold?.serial===value)return toast(tr('变量校验失败 · 本次未继续','Variable validation failed · Still paused'))
        if(type==='continued'&&S.hold?.serial===value){S.hold=null;emit('suspended')}
    },resume,runToCursor,openFrame(site){
        if(!session||!S.hold?.stack.includes(site))return
        if(source(site.path)!==session.sources.get(site.path))return toast(tr('草稿已更改 · 重新运行后定位','Draft changed · Restart to locate'))
        return act.goto(site.path,site.line,site.column)
    }})
    on('stopped',()=>{
        session=null
        S.hold=S.lastStop=null
        emit('suspended')
    })
}
