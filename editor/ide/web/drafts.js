import {state as S,modified,setting,dirty,debounce,textOf,on} from './core.js'
import {sessionKey} from './journal-owner.js'
import {persist,remove,stamp} from './journal.js'
export {recover} from './journal.js'

const timers=new WeakMap()

function snapshot(tab){
    const fields=tab.fields?.size?structuredClone(tab.fields):undefined
    return {revision:tab.revision,text:textOf(tab),fields,fieldSource:tab.fieldSource,
        base:'mergeBase' in tab?tab.mergeBase:tab.saved,conflict:!!tab.conflict,time:stamp()}
}

/** Cancel a pending save before discarding or moving its owning tab. */
export function discard(tab){
    timers.get(tab)?.cancel()
    return remove(tab.path)
}

export function flush(tab,urgent=false){
    if(!tab.editable||!S.tabs.includes(tab))return
    timers.get(tab)?.cancel()
    if(!dirty(tab))return discard(tab)
    return persist(tab.path,snapshot(tab),urgent)
}

export function record(tab){
    if(!tab.editable)return
    if(!timers.has(tab))timers.set(tab,debounce(()=>flush(tab),240))
    timers.get(tab)()
}

/** Keep the actual editor state, selection and undo history when a server move races with input. */
export function relocateDraft(tab,path){
    const old=tab.path
    timers.get(tab)?.cancel()
    tab.path=path
    if(!tab.editable)return
    if(!dirty(tab))return remove(old)
    return flush(tab,true).then(saved=>saved&&remove(old))
}

function emergency(){
    for(const tab of modified())flush(tab,true)
    if(document.body.dataset.ready==='true')remember()
}

function location(t){
    const result={path:t.path,mode:t.mode}
    if(t.cm){
        const {anchor,head}=t.cm.selection.main
        Object.assign(result,{revision:t.revision,length:t.cm.doc.length,anchor,head,scroll:t.scroll,left:t.left,topLine:t.topLine})
    }
    return result
}
export function restorePosition(t,info){
    if(!t?.cm||t.revision!==info.revision||t.cm.doc.length!==info.length)return
    const {anchor,head,scroll,left}=info
    if([anchor,head].every(n=>Number.isInteger(n)&&n>=0&&n<=info.length))
        t.cm=t.cm.update({selection:{anchor,head}}).state
    if(Number.isFinite(scroll))t.scroll=Math.max(0,scroll)
    if(Number.isFinite(left))t.left=Math.max(0,left)
    if(Number.isInteger(info.topLine?.pos))t.topLine=info.topLine
}
export function remember() {
    if(!S.project||!S.tab&&!S.tabs.length&&document.body.dataset.ready!=='true')return
    const tabs=S.tabs.filter(t=>t.kind!=='player').map(location)
    setting(sessionKey(),{tabs,active:S.tab?.path,pair:S.pair?.map(t=>t.path)})
}
export function protectTabs() {
    const schedule=debounce(remember,300)
    on('cursor',schedule);on('scrolled',schedule)
    addEventListener('pagehide',emergency)
    document.addEventListener('visibilitychange',()=>{if(document.hidden)emergency()})
    addEventListener('beforeunload',e=>{
        if(!modified().length)return
        emergency()
        e.preventDefault();e.returnValue=''
    })
}
