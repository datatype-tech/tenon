import {tr,act,state as S,api,emit,toast,textOf,dirty,log,debounce} from './core.js'
import {location,presence,receive} from './shared-presence.js'
import {adopt} from './saving.js'
import {record,discard} from './drafts.js'

export const owned=s=>s&&s.owner!==0&&s.owner!==s.mine
const active=(t,s)=>t.coedit===s&&S.tabs.includes(t)&&s.path===t.path
const changed=(t,s)=>t.fields?.size||textOf(t)!==s.anchor
const post=data=>api('coedit',data,AbortSignal.timeout(16000))

function report(t,s){
    presence(t,s)
    act.sync()
    emit('shared',t)
}

function stats(s,reply){
    const {users,mine,owner,events,version,dirty,saved}=reply
    Object.assign(s,{users,mine,owner,latest:version,dirty,saved,error:''})
    if(events)s.events=events
}

export function depart(t,reason=''){
    const s=t.coedit
    if(!s)return
    delete t.coedit
    clearTimeout(s.timer)
    s.soon.cancel()
    post({path:s.path,key:s.key,op:'leave'}).catch(()=>{})
    if(S.tabs.includes(t)){
        t.sharedPaused=dirty(t)||!!reason
        report(t)
        if(reason){log(reason,'warning');toast(reason,'error')}
    }
}

/** On join an existing private draft is based on the last disk revision. */
export async function join(t,name){
    if(!t.editable||t.joining||t.coedit||!S.tabs.includes(t))return
    if(t.conflict||t.removed)throw Error(tr('请先处理文件的磁盘冲突','Resolve the disk conflict first'))
    const path=t.path,revision=t.revision
    t.joining=true
    try{
        const reply=await post({op:'join',name,path,revision})
        const key=reply.key
        if(!S.tabs.includes(t)||path!==t.path||revision!==t.revision||t.conflict){
            await post({op:'leave',path,key})
            throw Error(tr('文件已变化，请重新加入','File changed. Rejoin this session.'))
        }
        const s=t.coedit={path,key,base:reply.fromDisk,anchor:t.saved,events:[],
            soon:debounce(()=>tick(t),380)}
        stats(s,reply)
        if(!dirty(t)){
            s.base=s.latest
            s.anchor=reply.text
            receive(t,s.anchor)
        }
        report(t,s)
        await tick(t)
    }finally{delete t.joining}
}

function update(t,s,r,sent,revision,offered){
    if(!active(t,s))return
    stats(s,r)
    if(r.disk&&revision===t.revision){
        adopt(t,r.disk)
        if(dirty(t))record(t)
        else discard(t)
        emit('saved',[t])
    }
    if(r.ack){
        s.anchor=sent
        s.base=r.version
        delete s.clash
    }else if(t.fields?.size||textOf(t)!==sent){
        /** A local keystroke arrived after the request. Keep its original base for retry. */
    }else if(r.conflicts?.length){
        if(!s.clash)toast(tr('共享草稿有重叠修改，请打开实时协作逐项选择','The shared draft has overlapping changes. Review them in Live editing.'),'error')
        s.clash={text:sent,against:r.version,items:r.conflicts,choices:{}}
    }else if(r.text!==undefined&&(!changed(t,s)||offered&&r.candidate!==undefined)){
        s.base=r.version
        s.anchor=r.text
        delete s.clash
        receive(t,r.candidate??r.text)
    }
    if(s.clash&&(s.clash.against!==r.version||s.clash.text!==textOf(t)))delete s.clash
    report(t,s)
}

async function exchange(t,s,op='pulse',options={}){
    if(!active(t,s)||s.saving)return
    const sent=textOf(t),revision=t.revision
    const pending=op==='pulse'&&!t.fields?.size&&sent!==s.anchor&&!owned(s)
    const offer=pending&&(!s.clash||options.choices)
    const payload={path:s.path,key:s.key,op,base:s.base,revision,seen:s.latest,...location(t),...options}
    if(offer)payload.text=sent
    const result=await post(payload)
    update(t,s,result,sent,revision,offer)
}

function schedule(t,s){
    clearTimeout(s.timer)
    if(!active(t,s))return
    const quick=changed(t,s)&&!t.fields?.size&&!s.error&&!s.clash&&!owned(s)
    s.timer=setTimeout(()=>tick(t),quick?420:document.hidden?5000:1250)
}

/** Serialize requests per tab and keep the heartbeat alive even while resolving conflicts. */
export async function tick(t,op='pulse',options={}){
    const s=t.coedit
    if(!s)return
    if(t.path!==s.path)return depart(t,tr('文件路径已变化，已退出实时协作','Left live editing because the file path changed'))
    while(s.pending)await s.pending
    if(!active(t,s)||s.saving)return
    if(options.choices&&(!s.clash||s.clash.text!==textOf(t)||s.clash.against!==options.against))
        throw Error(tr('冲突内容已变化，请重新检查','Conflicts changed. Review again.'))
    let error
    s.pending=exchange(t,s,op,options).catch(e=>{error=e})
    await s.pending
    delete s.pending
    if(!active(t,s))return
    if(error&&op==='pulse'){
        if(error.status===409){
            depart(t,error.message)
            await act.checkDisk(t).catch(()=>{})
            return
        }
        const message=error.status?error.message:tr('协作连接中断，正在重试','Lost connection. Reconnecting…')
        if(s.error!==message)toast(message,'error')
        s.error=message
        report(t,s)
    }
    schedule(t,s)
    if(error&&op!=='pulse')throw error
}

export async function settle(t){
    const s=t.coedit
    if(!s)throw Error(tr('实时协作已结束','Live editing ended'))
    for(let i=0;i<3;i++){
        await tick(t)
        if(!active(t,s))throw Error(tr('文件状态已变化，请重新确认后保存','File state changed. Review before saving.'))
        if(s.error)throw Error(s.error)
        if(s.clash)throw Error(tr('请在实时协作中解决重叠修改','Resolve overlapping changes in Live editing'))
        if(owned(s))throw Error(tr('对方正在独占编辑，本地改动会在释放后同步','Another user has the lock. Your edits will sync when it is released.'))
        if(!changed(t,s)&&s.latest===s.base)return s
    }
    throw Error(tr('共享草稿正在变化，请稍后再试','The shared draft is changing. Try again shortly.'))
}

export async function reserve(t){
    if(t.joining)throw Error(tr('正在加入实时协作，请稍后保存','Joining live editing. Save after connecting.'))
    if(!t.coedit)return
    const s=await settle(t)
    s.saving=true
    return s
}

export function release(t,s){
    if(!s)return
    delete s.saving
    schedule(t,s)
}
