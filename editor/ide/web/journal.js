import {tr,log} from './core.js'
import {entry,describe} from './journal-owner.js'

/** IndexedDB is authoritative. A synchronous copy covers a page closing before its transaction commits. */
let db,warned=false,clock=0
const pending=new Map()

function warn(error){
    if(warned)return
    warned=true
    log(tr('本地草稿库不可用 · ','Local drafts unavailable · ')+(error?.message||tr('浏览器限制了存储','Browser storage restricted')),'warning')
}

async function connect(){
    return db??=new Promise((resolve,reject)=>{
        const request=indexedDB.open('tenon-editor-v1',1)
        request.onupgradeneeded=()=>request.result.createObjectStore('drafts')
        request.onsuccess=()=>{
            request.result.onversionchange=()=>{request.result.close();db=null}
            resolve(request.result)
        }
        request.onerror=()=>{db=null;reject(request.error)}
    })
}

async function transaction(id,method,value){
    const db=await connect()
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('drafts',method==='get'?'readonly':'readwrite')
        const store=tx.objectStore('drafts')
        const request=method==='put'?store.put(value,id):store[method](id)
        tx.oncomplete=()=>resolve(request.result)
        tx.onabort=()=>reject(tx.error)
    })
}

/** Order reads behind previous writes and deletes for the same project path only. */
function enqueue(id,work){
    const task=(pending.get(id)||Promise.resolve()).then(()=>work(id)).catch(warn)
    pending.set(id,task)
    task.finally(()=>{if(pending.get(id)===task)pending.delete(id)})
    return task
}

const emergency=id=>id+'.emergency'
function read(id){
    try{
        const item=JSON.parse(localStorage.getItem(emergency(id)))
        if(typeof item?.text!=='string'||!Number.isFinite(item.time))return
        if(item.fields)item.fields=new Map(item.fields)
        return item
    }catch{return undefined}
}

function forget(id,time){
    try{
        if(time===undefined||read(id)?.time<=time)localStorage.removeItem(emergency(id))
    }catch{}
}

function backup(id,value){
    try{
        const fields=value.fields?[...value.fields]:undefined
        localStorage.setItem(emergency(id),JSON.stringify({...value,fields}))
        return true
    }catch{return false}
}

export function stamp(){
    clock=Math.max(Date.now(),clock+1)
    return clock
}

export function lookup(id){
    return enqueue(id,async id=>{
        let saved
        try{saved=await transaction(id,'get')}catch(e){warn(e)}
        const copy=read(id)
        const best=copy&&(!saved||copy.time>=saved.time)?copy:saved
        if(best&&typeof best.text==='string'){
            clock=Math.max(clock,best.time||0)
            return best
        }
    })
}

export const recover=name=>lookup(entry(name))
export function persist(name,value,urgent=false){
    if(urgent)backup(entry(name),value)
    return enqueue(entry(name),async id=>{
        try{
            await transaction(id,'put',value)
            forget(id,value.time)
            return true
        }catch(e){
            if(read(id)?.time>value.time||backup(id,value))return true
            warn(e)
            return false
        }
    })
}

export function remove(name){
    const time=stamp()
    forget(entry(name),time)
    return enqueue(entry(name),async id=>{
        forget(id,time)
        await transaction(id,'delete')
        return true
    })
}

/** Enumerate paths first. Opening the picker should not deserialize every project buffer. */
export async function listEntries(){
    await Promise.all([...pending.values()])
    const ids=new Set()
    try{
        const db=await connect()
        await new Promise((resolve,reject)=>{
            const tx=db.transaction('drafts','readonly')
            const request=tx.objectStore('drafts').openKeyCursor()
            request.onsuccess=()=>{
                const cursor=request.result
                if(!cursor)return
                if(describe(cursor.key))ids.add(cursor.key)
                cursor.continue()
            }
            tx.oncomplete=resolve
            tx.onabort=()=>reject(tx.error)
        })
    }catch(e){warn(e)}
    try{
        for(let i=0;i<localStorage.length;++i){
            const name=localStorage.key(i)
            if(name?.endsWith('.emergency'))ids.add(name.slice(0,-10))
        }
    }catch{}
    return [...ids].map(describe).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name))
}

/** Only delete the inspected revision. A different window can commit while a prompt is open. */
export function erase({id},time){
    return enqueue(id,async()=>{
        if(read(id)?.time>time)return false
        const db=await connect()
        let changed=false
        await new Promise((resolve,reject)=>{
            const tx=db.transaction('drafts','readwrite')
            const store=tx.objectStore('drafts')
            const request=store.get(id)
            request.onsuccess=()=>{
                if(request.result?.time>time)changed=true
                else store.delete(id)
            }
            tx.oncomplete=resolve
            tx.onabort=()=>reject(tx.error)
        })
        if(!changed)forget(id,time)
        return !changed
    })
}
