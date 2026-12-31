/** Keep large, immutable file contents out of the frequently updated project record. */
import {tr} from './project-language.js'

const splitAt=16*1024
const prefix=key=>key+'.data.'
const invalid=()=>Error(tr('工程资源缺失或不完整，已停止写入','Project data missing or incomplete. Save cancelled.'))

/** Limit removal to this project's payloads. A project key never contains a user path. */
export function removeBuffers(store,key){
    const start=prefix(key)
    store.delete(IDBKeyRange.bound(start,start+'\uffff'))
}

/** The same payload can move between the workspace, a restored folder and file history. */
function mapFiles(doc,convert){
    const visit=file=>{
        if(!file)return file
        const row=file.data?{...file,data:convert(file.data)}:file
        return file.children?{...row,children:file.children.map(visit)}:row
    }
    const map=(items,fn)=>new Map(Array.from(items,([key,value])=>[key,fn(value)]))
    return {format:2,changes:map(doc.changes,visit),trash:map(doc.trash,visit),
        history:map(doc.history,rows=>rows.map(visit))}
}

/** Fetch only payloads this tab has not read. All requests share the revision check transaction. */
export function unpack(store,key,doc,cache,ready,fail){
    if(!doc.format)return ready(doc,new Map())
    if(doc.format!==2||!Array.isArray(doc.buffers))throw invalid()
    const buffers=new Map()
    const finish=()=>{
        const entries=mapFiles(doc,value=>{
            if(value instanceof Uint8Array)return value
            const data=buffers.get(value.id)
            if(!data||data.byteLength!==value.length)throw invalid()
            return data
        })
        ready(entries,buffers)
    }
    let pending=0
    for(const id of doc.buffers){
        if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw invalid()
        if(cache.has(id)){buffers.set(id,cache.get(id));continue}
        const read=store.get(prefix(key)+id)
        pending++
        read.onsuccess=()=>{
            try{
                if(!(read.result instanceof Uint8Array))throw invalid()
                buffers.set(id,read.result)
                if(!--pending)finish()
            }catch(error){fail(error)}
        }
    }
    if(!pending)finish()
}

/** Files are replaced on edit. Reuse their existing bytes even when their paths change. */
export function pack(store,key,doc,cache){
    if(!doc.format){
        store.put(doc,key)
        return cache
    }
    const ids=new Map(),buffers=new Map()
    for(const [id,data] of cache)ids.set(data,id)
    const encoded=mapFiles(doc,data=>{
        if(!(data instanceof Uint8Array))throw invalid()
        if(data.byteLength<splitAt)return data
        let id=ids.get(data)
        if(!id){
            id=crypto.randomUUID()
            store.add(data,prefix(key)+id)
            ids.set(data,id)
        }
        buffers.set(id,data)
        return {id,length:data.byteLength}
    })
    for(const id of cache.keys())if(!buffers.has(id))store.delete(prefix(key)+id)
    store.put({...encoded,buffers:[...buffers.keys()]},key)
    return buffers
}
