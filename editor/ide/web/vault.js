import {tr} from './project-language.js'
import {blank} from './project-session.js'
import {removeBuffers} from './project-buffers.js'
/** The project list, initial files and editable overlays live in one database.
 * Store initial files once. Saving a one-line edit never rewrites every model. */
let connection
export function database(){
    if(!connection)connection=new Promise((resolve,reject)=>{
        const open=indexedDB.open('tenon-samples',1)
        open.onupgradeneeded=()=>open.result.createObjectStore('projects')
        open.onsuccess=()=>{
            const db=open.result
            db.onversionchange=()=>{connection=null;db.close()}
            resolve(db)
        }
        open.onerror=()=>{connection=null;reject(open.error)}
    })
    return connection
}
async function transact(fn,mode='readonly'){
    const db=await database()
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('projects',mode)
        const store=tx.objectStore('projects')
        tx.onabort=()=>reject(tx.error||Error(tr('无法更新工程库','Could not update the project library')))
        let request
        try{request=fn(store)}catch(error){
            tx.abort()
            reject(error)
            return
        }
        tx.oncomplete=()=>resolve(request?.result)
    })
}
/** Older editors leave new projects alone. Save a ZIP to move files between versions. */
const metaKey=id=>'meta2.'+id
export const overlay=id=>'edits.'+id
export const catalogue=()=>transact(store=>store.getAll(IDBKeyRange.bound('meta.','meta2.\uffff')))

export function project(id) {
    if(!/^[a-f0-9-]{36}$/.test(id))return
    return transact(store=>{
        const header=store.get(metaKey(id)),legacy=store.get('meta.'+id),files=store.get('original.'+id)
        return {get result(){
            const meta=header.result||legacy.result,entries=files.result
            return meta&&entries?{meta,entries}:null
        }}
    })
}
export function create(title,entries,template,shortcut=false){
    const meta={id:crypto.randomUUID(),title,template,shortcut,count:entries.filter(f=>f.kind!=='dir').length,time:Date.now(),
        size:entries.reduce((n,f)=>n+(f.size||0),0)}
    return transact(store=>{
        store.add(meta,metaKey(meta.id))
        store.add(entries,'original.'+meta.id)
        store.add({format:2,buffers:[],...blank()},overlay(meta.id))
    },'readwrite').then(()=>meta)
}
export function retitle(id,title) {
    return transact(store=>{
        const header=store.get(metaKey(id)),legacy=store.get('meta.'+id)
        legacy.onsuccess=()=>{
            const row=header.result||legacy.result
            if(!row){store.transaction.abort();return}
            store.put({...row,title},header.result?metaKey(id):'meta.'+id)
        }
    },'readwrite')
}
export function remove(id){
    return transact(store=>{
        for(const key of [metaKey(id),'meta.'+id,'original.'+id,overlay(id)])store.delete(key)
        removeBuffers(store,overlay(id))
    },'readwrite')
}
