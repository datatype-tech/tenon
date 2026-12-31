/** Load and modify project snapshots without exposing uncommitted edits to other commands. */
import {tr} from './project-language.js'
import {unpack,pack} from './project-buffers.js'

export const blank=()=>({changes:new Map(),trash:new Map(),history:new Map()})

/** Store operations replace rows, arrays and bytes. Only the three maps need to be mutable. */
function draft(source){
    return {...source,changes:new Map(source.changes),history:new Map(source.history),trash:new Map(source.trash)}
}

/** A failed multi-file edit restores the latest committed revisions, including another tab's work. */
export function projectSession(db,key,owned,publish){
    let current=blank(),cache=new Map()
    return action=>new Promise((resolve,reject)=>{
        if(!db){
            const next=draft(current)
            publish(next)
            try{
                const result=action?.()
                current=next
                resolve(result)
            }finally{publish(current)}
            return
        }
        const tx=db.transaction('projects',action?'readwrite':'readonly')
        const store=tx.objectStore('projects')
        const read=store.get(key)
        let updated,retained,response,reason
        const fail=error=>{
            reason=error
            tx.abort()
        }
        const loaded=(base,buffers)=>{
            current=base
            cache=buffers
            if(!action){updated=base;retained=buffers;return}
            updated=draft(base)
            publish(updated)
            try{response=action()}finally{publish(base)}
            retained=pack(store,key,updated,buffers)
        }
        read.onsuccess=()=>{
            try{
                if(owned&&!read.result)throw Error(tr('项目已在其他页面移除，请先下载草稿',
                    'Project removed in another tab. Download your draft first'))
                unpack(store,key,read.result||blank(),cache,loaded,fail)
            }catch(error){fail(error)}
        }
        tx.onabort=()=>{
            publish(current)
            reject(reason||tx.error||Error(tr('浏览器存储失败','Browser storage failed')))
        }
        tx.oncomplete=()=>{
            current=updated
            cache=retained
            publish(current)
            resolve(response)
        }
    })
}
