// Overlay for the public sample only. A single IndexedDB transaction compares
// the last revision and writes the new data across all changed tabs.
import {checkRevision} from './move-plan.js'
import {ext,base,dir,log,toast} from './core.js'
import {kindOf,editable,valid} from './archive.js'
import {database,overlay} from './vault.js'
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})
const token=()=>crypto.randomUUID()
let db,owned=false,local={changes:new Map(),trash:new Map(),history:new Map()},original,build
export const items=()=>[...new Map([...original,...local.changes]).values()].filter(Boolean)
export const cleanAssets=()=>![...local.changes.keys()].some(path=>path.startsWith('assets/')&&!path.endsWith('.tnm'))
export const get=path=>local.changes.has(path)?local.changes.get(path):original.get(path)
export const metadata=entry=>{const {data,...rest}=entry;return rest}
export const text=entry=>dec.decode(entry.data).replace(/\r\n/g,'\n')
export const history=path=>local.history.get(path)||[]
export const trash=()=>[...local.trash].reverse().map(([id,item])=>({id,path:item.path,size:item.size,time:item.time}))

export async function setup(entries,binaries,id) {
    original=new Map(entries.map(e=>[e.path,binaries?{...e,data:binaries[e.path]}:e]))
    owned=!!id
    build=id?overlay(id):'sample.1.'+get('bid.mod').stamp
    try {
        db=await database()
        await commit(()=>{})
    }catch(error){
        if(id)throw error
        db=null
        log('此浏览器无法访问 IndexedDB，请在关闭页面前下载工程。','warning')
        toast('浏览器存储不可用，修改仅在当前页面有效','error')
    }
}
function commit(fn) {
    if(!db) {
        const copy=structuredClone(local)
        try {return Promise.resolve(fn())}catch(e){local=copy;throw e}
    }
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('projects','readwrite')
        const store=tx.objectStore('projects'),read=store.get(build)
        let previous=local,response
        read.onsuccess=()=>{
            if(owned&&!read.result){
                tx.abort();reject(Error('项目已在其他页面移除，请先下载草稿'));return
            }
            local=read.result||{changes:new Map(),history:new Map(),trash:new Map()}
            previous=read.result?structuredClone(local):previous
            try {response=fn();store.put(local,build)}
            catch(e){local=previous;tx.abort();reject(e)}
        }
        tx.onabort=()=>{local=previous;reject(tx.error||Error('浏览器存储失败'))}
        tx.oncomplete=()=>resolve(response)
    })
}
function check(path) {
    if(!valid(path))throw Error('无效的工程相对路径')
    if(get(path))throw Error('目标已存在')
    if(dir(path)&&get(dir(path))?.kind!=='dir')throw Error('请先创建上级目录')
}
function update(item) {
    const {path,data}=item
    if(item.kind!=='dir'&&data.byteLength>32*1024*1024)throw Error('在线演示单个文件最多 32 MiB')
    if(item.editable&&data.byteLength>4*1024*1024)throw Error('文本文件不能超过 4 MiB')
    if(item.editable)text(item)
    const row={...item,stamp:token(),size:data?.byteLength||0}
    delete row.thumbnail
    local.changes.set(path,row)
    return {...metadata(row),revision:row.stamp}
}
function save({path,revision,text}) {
    const current=get(path)
    if(!current?.editable||current.stamp!==revision)throw Object.assign(Error('版本已改变，请刷新后再试'),{status:409})
    const source=current.eol==='CRLF'?text.replace(/\r?\n/g,'\r\n'):text
    const result=update({...current,data:enc.encode((current.bom?'\ufeff':'')+source)})
    local.history.set(path,[{id:token(),size:current.size,data:current.data,time:Date.now()},...history(path)].slice(0,32))
    return result
}
function mutate(route,arg) {
    const {path,destination}=arg
    if(route==='save')return arg.files.map(save)
    if(route==='create'||route==='upload'){
        check(path)
        const kind=arg.folder?'dir':kindOf(path)
        if(!kind)throw Error('不支持该文件类型')
        return update({kind,path,editable:editable.has(kind),mime:arg.mime,data:arg.data||enc.encode(arg.text||'')})
    }
    if(route==='restore'){
        const item=local.trash.get(arg.id)
        if(!item)throw Error('未找到回收站记录')
        check(item.path)
        local.trash.delete(arg.id)
        return update(item)
    }
    const current=get(path)
    if(!current)throw Error('文件不存在')
    if(route!=='duplicate'&&!owned&&original.has(path))throw Error('为保留演示资源，请在本机 SDK 中移动或删除原始文件')
    if(items().some(item=>item.path.startsWith(path+'/')))throw Error('请先移走目录中的内容')
    if(route==='trash'){
        const id=token()
        local.trash.set(id,{...current,time:Date.now()})
        local.changes.set(path,null)
        return {id}
    }
    check(destination)
    if(current.kind!=='dir'&&ext(path)!==ext(destination))throw Error('请保留文件类型')
    if(route==='rename')local.changes.set(path,null)
    const copy={...current,path:destination,original:false}
    if(current.kind==='scene'){
        const name=base(destination).slice(0,-4)
        if(!/^[A-Za-z_]\w*$/.test(name))throw Error('无效的关卡名称')
        copy.data=enc.encode(text(current).replace(/\blevel\s+\w+/,'level '+name))
    }
    return update(copy)
}
export async function storeFolder(path,files) {
    const buffer=[]
    for(const {path:relative,file} of files)
        buffer.push({path:path+'/'+relative,mime:file.type,data:new Uint8Array(await file.arrayBuffer())})
    return commit(()=>{
        const known=new Map(items().map(f=>[f.path.normalize().toLowerCase(),f.path]))
        const made=new Set()
        function add(item,folder=false) {
            const key=item.path.normalize().toLowerCase()
            if(known.has(key))throw Error('名称冲突 · '+item.path)
            mutate('create',{...item,folder})
            known.set(key,item.path)
            if(folder)made.add(item.path)
        }
        add({path},true)
        for(const file of buffer){
            let part=path
            for(const name of file.path.slice(path.length+1).split('/').slice(0,-1)){
                part+='/'+name
                if(!made.has(part))add({path:part},true)
            }
            add(file)
        }
    })
}
export function applyMove(plan){
    return commit(()=>{
        const {revisions,moves,patches}=plan
        checkRevision(items(),revisions)
        for(const [path,patch] of patches){
            const item=get(path)
            if(patch.data)update({...item,data:patch.data})
            else{
                if(path==='assets/tenon.hud.json'&&enc.encode(patch.text).length>131072)
                    throw Error('移动后界面文件超过 128 KiB')
                save({path,revision:item.stamp,text:patch.text})
            }
        }
        // Sources and destinations never intersect. Keep each tab's original
        // history with its file and keep checks in the same IDB transaction.
        for(const [path,target] of moves){
            const current=get(path)
            if(!current||get(target)||(!owned&&original.has(path)))throw Error('文件不可移动 · '+path)
            local.changes.set(path,null)
            update({...current,path:target,original:false})
            const records=history(path)
            local.history.delete(path)
            if(records.length)local.history.set(target,[...records,...history(target)].slice(0,32))
        }
    })
}
export function write(route,data){return commit(()=>mutate(route,data))}
