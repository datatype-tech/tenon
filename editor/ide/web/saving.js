import {isTimeline} from './timeline-files.js'
import {missing,exists} from './recovery.js'
import {phrases} from './phrases.js'
import {MergeView,EditorState,EditorView,lineNumbers} from './vendor.js'
import {tr,state as S,$,act,api,query,textOf,dirty,modified,el,span,guard,toast,log,emit,on,debounce,base,demo,blob,typeOf,structuredKinds} from './core.js'
import {replace,prepare,markers} from './editor.js'
import {record,discard,flush} from './drafts.js'
import {clearFields} from './changes.js'
import {resolveMerge} from './merge-panel.js'
import {panel} from './dialogs.js'
import {bid,theme,tml} from './bid.js'

export async function diff(t,other,history=false) {
    const path=t.path,revision=t.revision,local=textOf(t),generation=t.generation,fields=t.fieldVersion
    const ancestor='mergeBase' in t?t.mergeBase:t.saved
    const canMerge=!history&&typeof ancestor==='string'&&!t.fields?.size&&ancestor!==other.text&&local!==other.text
    const body=el('div','stack fill')
    const info=el('div','row')
    info.append(span(history?tr('历史版本','History'):tr('磁盘上的版本','Disk version'),'fill muted'),span(tr('当前草稿','Current draft'),'fill muted'))
    const host=el('div','fill scroller')
    body.append(info,host)
    const answer=panel((history?tr('比较版本 · ','Compare versions · '):tr('外部修改 · ','External changes · '))+base(t.path),body,
        [['',tr('关闭','Close')],['download',tr('下载草稿','Download draft'),'solid','Download'],
            history?['use',tr('恢复至草稿','Restore as draft'),'primary']:['use',tr('使用磁盘版','Use disk version'),'solid'],
            !history&&['keep',tr('保留草稿继续编辑','Keep editing draft'),canMerge?'solid':'primary'],
            canMerge&&['merge',tr('三方合并','Three-way merge'),'primary']].filter(Boolean),'diff')
    const extensions=[EditorState.phrases.of(phrases),EditorState.readOnly.of(true),EditorView.editable.of(false),lineNumbers(),theme,
        t.kind==='script'?bid:t.kind==='scene'?tml:[],EditorView.lineWrapping]
    const view=new MergeView({a:{doc:other.text,extensions},b:{doc:local,extensions},parent:host,highlightChanges:true,
        gutter:true,collapseUnchanged:{margin:4,minSize:14}})
    const choice=await answer
    view.destroy()
    if(choice==='download')blob(local,base(path))
    if(!['use','keep','merge'].includes(choice))return
    const merged=choice==='merge'?await resolveMerge(base(path),ancestor,local,other.text):null
    if(choice==='merge'&&merged===null)return
    if(!S.tabs.includes(t)||t.path!==path||t.revision!==revision||t.generation!==generation||t.fieldVersion!==fields||textOf(t)!==local)
        return toast(tr('比较期间文件已经变化，请重新比较','File changed during comparison. Compare again.'),'error')
    if(!history)adopt(t,other)
    if(choice==='merge')replace(t,merged,'input.merge')
    if(choice==='use'){
        if(t.fields)clearFields(t)
        replace(t,other.text)
    }
    if(!history){t.conflict=false;delete t.mergeBase}
    if(dirty(t))await flush(t,true);else await discard(t)
    if(t===S.tab)act.activate(t)
    act.sync()
    toast(choice==='merge'?tr('已合并到草稿，请检查后保存','Merged into draft. Review before saving.'):choice==='keep'?tr('保留当前草稿，再次保存将替换磁盘版本',
        'Draft kept. Saving again will replace the disk version.'):history?tr('已恢复为未保存的草稿','Restored as an unsaved draft'):tr('已使用磁盘版本','Loaded disk version'))
}
export function adopt(t,other){
    Object.assign(t,{saved:other.text,revision:other.revision,stamp:other.stamp,size:other.size})
    S.sources[t.path]=other.text
    const entry=S.files.get(t.path)
    if(entry)Object.assign(entry,{stamp:other.stamp,size:other.size})
}

export async function checkDisk(t,manual=false) {
    if(!t?.editable||!S.tabs.includes(t))return
    if(t.coedit)return act.coeditTick(t)
    const version=t.revision,path=t.path
    let fresh
    try{fresh=await api(query('document',path))}
    catch(error){
        if(!await exists(path)&&t.path===path&&t.revision===version)return missing(t,manual)
        throw error
    }
    if(!S.tabs.includes(t)||t.path!==path||t.revision!==version||t.coedit)return
    t.removed=false
    if(fresh.text===textOf(t)&&!t.fields?.size){
        adopt(t,fresh)
        t.conflict=false
        delete t.mergeBase
        if(!dirty(t))discard(t)
        act.sync()
        if(manual)toast(tr('当前内容与磁盘一致','Matches disk version'))
        return
    }
    if(fresh.revision===version&&!t.conflict) {
        if(manual)toast(tr('磁盘版本没有变化','No changes on disk'))
        return
    }
    if(dirty(t)||t.conflict){
        t.conflict=true
        record(t)
        if(manual)await diff(t,fresh)
        return
    }
    Object.assign(t,fresh,{cm:null,saved:fresh.text,conflict:false,topLine:null})
    if(structuredKinds.includes(typeOf(t)))t.kind=typeOf(t)
    else if(isTimeline(t.path,t.text))t.kind="timeline"
    prepare(t)
    markers(t,S.issues)
    S.sources[t.path]=fresh.text
    S.files.set(t.path,fresh)
    if(t===S.tab||S.pair?.includes(t))act.activate(S.tab)
    log(tr('重新载入 · ','Reload · ')+t.path)
}
let saving
async function commit(tabs,auto) {
    if(tabs.some(t=>t.conflict)) {
        if(!auto)await checkDisk(tabs.find(t=>t.conflict),true)
        return !tabs.some(t=>dirty(t)||t.conflict)
    }
    const shared=[]
    try {
        for(const t of tabs)shared.push(t.coedit||t.joining?await act.reserveShared(t):null)
        return await writeTabs(tabs,auto,shared)
    }finally{
        for(const [i,s] of shared.entries())if(s)act.releaseShared(tabs[i],s)
    }
}
async function writeTabs(tabs,auto,shared){
    const files=tabs.map((t,i)=>{
        const s=shared[i]
        if(s&&s!==t.coedit)throw Error(tr('保存期间协作状态已变化','Collaboration state changed while saving'))
        return {path:t.path,text:textOf(t),revision:t.revision,session:s?.key,version:s?.base}
    })
    try {
        const result=await api('save',{files})
        for(const [i,f] of result.entries()){
            const tab=tabs[i]
            if(!S.tabs.includes(tab)||tab.path!==files[i].path||f.path!==files[i].path)continue
            tab.conflict=false
            delete tab.sharedPaused
            delete tab.mergeBase
            tab.saved=files[i].text;tab.revision=f.revision;tab.stamp=f.stamp;tab.size=f.size
            S.sources[f.path]=tab.saved
            S.files.set(f.path,f)
            if(!dirty(tab))discard(tab)
            else flush(tab,true)
        }
    } catch(e) {
        if(e.status===409||e.status===400||e.status===404){
            const data=await api('tree')
            const names=new Set(data.items.map(item=>item.path))
            const removed=tabs.find((t,i)=>S.tabs.includes(t)&&files[i].path===t.path&&!names.has(t.path))
            if(removed){
                await missing(removed,!auto)
                return !tabs.some(dirty)
            }
            if(e.status===409){
                for(const [i,t] of tabs.entries()){
                    if(!S.tabs.includes(t)||files[i].path!==t.path)continue
                    await checkDisk(t)
                    if(!t.conflict)continue
                    log(tr('磁盘版本发生变化 · ','Disk version changed · ')+t.path,'warning')
                    if(!auto)await checkDisk(t,true)
                    return !tabs.some(dirty)
                }
                if(!tabs.some(dirty))return true
            }
        }
        throw e
    }
    act.sync()
    emit('saved',tabs)
    if(!auto)toast((demo?tr('已保存到此浏览器 · ','Saved in this browser · '):tr('已保存 · ','Saved · '))+(tabs.length===1?tabs[0].path:tabs.length+tr(' 个文件',' files')))
    return !tabs.some(dirty)
}
export async function save(all=false,t=S.tab,auto=false) {
    while(saving)await saving
    const group=(all?S.tabs.slice():[t]).filter(t=>!auto||!t?.coedit&&!t?.joining&&!t?.sharedPaused)
    if(act.flushScene&&!(await act.flushScene(group,auto)))return false
    while(saving)await saving
    const list=(all?modified():[t].filter(t=>S.tabs.includes(t)&&dirty(t)))
        .filter(t=>!auto||!t.coedit&&!t.joining&&!t.sharedPaused)
    if(!list.length){
        if(!auto&&!all)toast(tr('没有待保存的更改','No pending changes'))
        return true
    }
    saving=commit(list,auto)
    try {return await saving}finally{saving=null}
}
const autoSave=debounce(guard(()=>save(true,S.tab,true)),1500)
export function savingSetup(){
    Object.assign(act,{save,checkDisk,diff})
    $('save').onclick=guard(()=>save(true))
    for(const event of ['change','fields'])on(event,t=>{
        record(t)
        if(S.settings.autosave&&!t.conflict&&!t.coedit&&!t.joining&&!t.sharedPaused&&dirty(t))autoSave()
    })
    on('saved',()=>{act.refreshGraph();act.diagnoseSoon()})
}
