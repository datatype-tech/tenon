import {isTimeline} from './timeline-files.js'
import {phrases} from './phrases.js'
import {MergeView,EditorState,EditorView,lineNumbers} from './vendor.js'
import {state as S,$,act,api,query,textOf,dirty,modified,el,span,guard,toast,log,emit,on,debounce,base,demo,blob} from './core.js'
import {replace,prepare,markers} from './editor.js'
import {record,discard} from './drafts.js'
import {clearFields} from './changes.js'
import {panel} from './dialogs.js'
import {bid,theme,tml} from './bid.js'

export async function diff(t,other,history=false) {
    const body=el('div','stack fill')
    const info=el('div','row')
    info.append(span(history?'历史版本':'磁盘上的版本','fill muted'),span('当前草稿','fill muted'))
    const host=el('div','fill scroller')
    body.append(info,host)
    const answer=panel((history?'比较版本 · ':'外部修改 · ')+base(t.path),body,
        [['','关闭'],['download','下载草稿','solid','Download'],
            history?['use','恢复至草稿','primary']:['use','使用磁盘版','solid'],
            !history&&['keep','保留草稿继续编辑','primary']].filter(Boolean),'diff')
    const extensions=[EditorState.phrases.of(phrases),EditorState.readOnly.of(true),EditorView.editable.of(false),lineNumbers(),theme,
        t.kind==='script'?bid:t.kind==='scene'?tml:[],EditorView.lineWrapping]
    const view=new MergeView({a:{doc:other.text,extensions},b:{doc:textOf(t),extensions},parent:host,highlightChanges:true,
        gutter:true,collapseUnchanged:{margin:4,minSize:14}})
    const choice=await answer
    view.destroy()
    if(choice==='download')blob(textOf(t),base(t.path))
    if(choice==='use'||choice==='keep'){
        if(!history) {
            t.saved=other.text;t.revision=other.revision;t.conflict=false
            S.sources[t.path]=other.text
            Object.assign(S.files.get(t.path),{stamp:other.stamp,size:other.size})
        }
        if(choice==='use'){
            if(t.fields)clearFields(t)
            replace(t,other.text)
        }
        if(dirty(t))record(t);else discard(t.path)
        if(t===S.tab)act.activate(t)
        act.sync()
        toast(choice==='keep'?'保留当前草稿，再次保存将替换磁盘版本':history?'已恢复为未保存的草稿':'已使用磁盘版本')
    }
}
export async function checkDisk(t,manual=false) {
    if(!t?.editable||!S.tabs.includes(t))return
    const version=t.revision
    const fresh=await api(query('document',t.path))
    if(!S.tabs.includes(t)||t.revision!==version)return
    if(fresh.revision===version&&!t.conflict) {
        if(manual)toast('磁盘版本没有变化')
        return
    }
    if(dirty(t)||t.conflict){
        t.conflict=true
        if(manual)await diff(t,fresh)
        return
    }
    Object.assign(t,fresh,{cm:null,saved:fresh.text,conflict:false,topLine:null})
    if(t.path.startsWith('assets/')&&t.path.endsWith('.material.json'))t.kind='material'
    else if(t.path==='assets/tenon.graphics.json')t.kind='graphics'
    else if(t.path==='assets/tenon.hud.json')t.kind='hud'
    else if(t.path==='assets/tenon.controls.json')t.kind='controls'
    else if(isTimeline(t.path,t.text))t.kind="timeline"
    prepare(t)
    markers(t,S.issues)
    S.sources[t.path]=fresh.text
    S.files.set(t.path,fresh)
    if(t===S.tab||S.pair?.includes(t))act.activate(S.tab)
    log('重新载入 · '+t.path)
}
let saving
async function commit(tabs,auto) {
    if(tabs.some(t=>t.conflict)) {
        if(!auto)await checkDisk(tabs.find(t=>t.conflict),true)
        return false
    }
    const files=tabs.map(t=>({path:t.path,text:textOf(t),revision:t.revision}))
    try {
        const result=await api('save',{files})
        for(const [i,f] of result.entries()){
            const tab=tabs[i]
            tab.saved=files[i].text;tab.revision=f.revision;tab.stamp=f.stamp;tab.size=f.size
            S.sources[f.path]=tab.saved
            S.files.set(f.path,f)
            if(!dirty(tab))discard(f.path)
            else record(tab)
        }
    } catch(e) {
        if(e.status===409) {
            for(const t of tabs) {
                const current=await api(query('document',t.path))
                if(current.revision===t.revision)continue
                t.conflict=true
                log('磁盘版本发生变化 · '+t.path,'warning')
                if(!auto)await diff(t,current)
                return false
            }
        }
        throw e
    }
    act.sync()
    emit('saved',tabs)
    if(!auto)toast((demo?'已保存到此浏览器 · ':'已保存 · ')+(tabs.length===1?tabs[0].path:tabs.length+' 个文件'))
    return !tabs.some(dirty)
}
export async function save(all=false,t=S.tab,auto=false) {
    while(saving)await saving
    if(act.flushScene&&!(await act.flushScene(all?S.tabs.slice():[t],auto)))return false
    while(saving)await saving
    const list=all?modified():[t].filter(dirty)
    if(!list.length){
        if(!auto&&!all)toast('没有待保存的更改')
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
        if(S.settings.autosave&&!t.conflict&&dirty(t))autoSave()
    })
    on('saved',()=>{act.refreshGraph();act.diagnoseSoon()})
}
