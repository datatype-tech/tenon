// Browser-local crash recovery is separate from on-disk revisions and explicit Save.
import {key,state as S,modified,setting,dirty,debounce,log,tabFor,textOf,on} from './core.js'
let db
function connect() {
    return db??=new Promise((resolve,reject)=>{
        const request=indexedDB.open('tenon-editor-v1',1)
        request.onupgradeneeded=()=>request.result.createObjectStore('drafts')
        request.onsuccess=()=>resolve(request.result)
        request.onerror=()=>reject(request.error)
    })
}
async function operation(name,method,value) {
    const db=await connect()
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('drafts',method==='get'?'readonly':'readwrite')
        const store=tx.objectStore('drafts')
        const id=key('buffer.'+name)
        const request=method==='put'?store.put(value,id):store[method](id)
        tx.oncomplete=()=>resolve(request.result)
        tx.onabort=()=>reject(tx.error)
    })
}
let warned=false
function warn(e) {
    if(warned)return
    warned=true;log('本地草稿库不可用 · '+e.message,'warning')
}
export const recover=name=>operation(name,'get').catch(warn)
export const discard=name=>operation(name,'delete').catch(warn)
const timers=new WeakMap()
export function record(tab) {
    if(!tab.editable)return
    if(!timers.has(tab))timers.set(tab,debounce(()=>{
        if(!S.tabs.includes(tab))return
        if(!dirty(tab))return discard(tab.path)
        operation(tab.path,'put',{revision:tab.revision,text:textOf(tab),fields:tab.fields,fieldSource:tab.fieldSource,time:Date.now()}).catch(warn)
    },260))
    timers.get(tab)()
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
    setting('session',{tabs,active:S.tab?.path,pair:S.pair?.map(t=>t.path)})
}
export function protectTabs() {
    const schedule=debounce(remember,300)
    on('cursor',schedule);on('scrolled',schedule)
    addEventListener('pagehide',()=>{if(document.body.dataset.ready==='true')remember()})
    addEventListener('beforeunload',e=>{
        if(!modified().length)return
        e.preventDefault();e.returnValue=''
    })
}
