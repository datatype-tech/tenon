// The project list, initial files and editable overlays live in one database.
// Store initial files once. Saving a one-line edit never rewrites every model.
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
        tx.onabort=()=>reject(tx.error||Error('无法更新工程库'))
        const request=fn(store)
        tx.oncomplete=()=>resolve(request?.result)
    })
}
export const overlay=id=>'edits.'+id
export const catalogue=()=>transact(store=>store.getAll(IDBKeyRange.bound('meta.','meta.\uffff')))
export async function project(id) {
    if(!/^[a-f0-9-]{36}$/.test(id))return
    const [meta,entries]=await Promise.all(['meta.','original.'].map(key=>transact(store=>store.get(key+id))))
    return meta&&entries?{meta,entries}:null
}
export function create(title,entries){
    const meta={id:crypto.randomUUID(),title,count:entries.filter(f=>f.kind!=='dir').length,time:Date.now(),
        size:entries.reduce((n,f)=>n+(f.size||0),0)}
    return transact(store=>{
        store.add(meta,'meta.'+meta.id)
        store.add(entries,'original.'+meta.id)
        store.add({history:new Map(),changes:new Map(),trash:new Map()},overlay(meta.id))
    },'readwrite').then(()=>meta)
}
export function retitle(id,title) {
    return transact(store=>{
        const row=store.get('meta.'+id)
        row.onsuccess=()=>{
            if(!row.result){row.transaction.abort();return}
            store.put({...row.result,title},'meta.'+id)
        }
    },'readwrite')
}
export function remove(id){
    return transact(store=>{
        for(const key of ['meta.'+id,'original.'+id,overlay(id)])store.delete(key)
    },'readwrite')
}
