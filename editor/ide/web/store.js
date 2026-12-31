/** Overlay for the public sample only. A single IndexedDB transaction compares
 * the last revision and writes the new data across all changed tabs. */
import {materialize} from './sample-bytes.js'
import {checkRevision} from './move-plan.js'
import {tr,ext,base,dir,log,toast} from './core.js'
import {kindOf,editable,valid} from './archive.js'
import {database,overlay} from './vault.js'
import {blank,projectSession} from './project-session.js'
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})
const token=()=>crypto.randomUUID()
let commit,owned=false,local=blank(),original
export const items=()=>[...new Map([...original,...local.changes]).values()].filter(Boolean)
export async function readyItems(){
    await materialize(items())
    return items()
}
export const cleanAssets=()=>![...local.changes.keys()].some(path=>path.startsWith('assets/')&&!path.endsWith('.tnm'))
export const get=path=>local.changes.has(path)?local.changes.get(path):original.get(path)
export const metadata=entry=>{const {data,...rest}=entry;return rest}
export const text=entry=>dec.decode(entry.data).replace(/\r\n/g,'\n')
export const history=path=>local.history.get(path)||[]
export const trash=()=>[...local.trash].reverse().map(([id,item])=>({id,path:item.path,size:item.size,time:item.time,
    directory:item.kind==='dir',count:item.children?.length||0}))

/** Startup only reads the latest saved state. A blank sample may work entirely in memory. */
export async function setup(entries,binaries,id) {
    original=new Map(entries.map(e=>[e.path,binaries?{...e,data:binaries[e.path]}:e]))
    owned=!!id
    local=blank()
    const build=id?overlay(id):'sample.1.'+get('bid.mod').stamp
    const connect=db=>projectSession(db,build,owned,next=>{local=next})
    try {
        commit=connect(await database())
        await commit()
    }catch(error){
        if(id)throw error
        commit=connect(null)
        log(tr('此浏览器无法访问 IndexedDB，请在关闭页面前下载工程。','IndexedDB unavailable. Download your project before closing.'),'warning')
        toast(tr('浏览器存储不可用，修改仅在当前页面有效','Browser storage unavailable. Changes last until you close this tab'),'error')
    }
}
const canonical=path=>path.normalize().toLowerCase()
const namesExcept=ignore=>new Set(items().filter(f=>f.path!==ignore).map(f=>canonical(f.path)))

/** Reject names that would collide after extracting an exported project on a case-insensitive volume. */
function check(path,names) {
    if(!valid(path))throw Error(tr('无效的工程相对路径','Invalid project-relative path'))
    if(get(path))throw Error(tr('目标已存在','Target exists'))
    const key=canonical(path)
    if(names.has(key))throw Error(tr('目标名称冲突 · ','Target name conflict · ')+path)
    names.add(key)
    if(dir(path)&&get(dir(path))?.kind!=='dir')throw Error(tr('请先创建上级目录','Create the parent folder first'))
}
function update(item) {
    const {path,data}=item
    if(item.kind!=='dir'&&data.byteLength>32*1024*1024)throw Error(tr('在线演示单个文件最多 32 MiB','Web demo files cannot exceed 32 MiB'))
    if(item.editable&&data.byteLength>4*1024*1024)throw Error(tr('文本文件不能超过 4 MiB','Text files cannot exceed 4 MiB'))
    if(item.editable)text(item)
    const row={...item,stamp:token(),size:data?.byteLength||0}
    delete row.thumbnail
    local.changes.set(path,row)
    return {...metadata(row),revision:row.stamp}
}
function save({path,revision,text}) {
    const current=get(path)
    if(!current?.editable||current.stamp!==revision)throw Object.assign(Error(tr('版本已改变，请刷新后再试','Version changed. Refresh and try again')),{status:409})
    const source=current.eol==='CRLF'?text.replace(/\r?\n/g,'\r\n'):text
    const result=update({...current,data:enc.encode((current.bom?'\ufeff':'')+source)})
    local.history.set(path,[{id:token(),size:current.size,data:current.data,time:Date.now()},...history(path)].slice(0,32))
    return result
}
export function previewTrash(path){
    const entries=items(),contents=entries.filter(item=>item.path.startsWith(path+'/'))
    const files=contents.filter(item=>item.kind!=='dir')
    return {count:contents.length,files:files.length,size:files.reduce((n,f)=>n+f.size,0),
        revision:new Map(entries.map(f=>[f.path,f.stamp]))}
}
function mutate(route,arg,names) {
    const {path,destination}=arg
    if(route==='save')return arg.files.map(save)
    if(route==='create'||route==='upload'){
        if(arg.revision)checkRevision(items(),arg.revision)
        check(path,names||namesExcept())
        const kind=arg.folder?'dir':kindOf(path)
        if(!kind)throw Error(tr('不支持该文件类型','Unsupported file type'))
        return update({kind,path,editable:editable.has(kind),mime:arg.mime,data:arg.data||enc.encode(arg.text||'')})
    }
    if(route==='restore'){
        const item=local.trash.get(arg.id)
        if(!item)throw Error(tr('未找到回收站记录','Trash record missing'))
        const {children=[],time,...root}=item
        const used=namesExcept()
        let result
        for(const source of [root,...children]){
            check(source.path,used)
            const row=update(source===root&&root.kind==='dir'?{...root,size:0}:source)
            if(!result)result=row
        }
        local.trash.delete(arg.id)
        return result
    }
    const current=get(path)
    if(!current)throw Error(tr('文件不存在','File missing'))
    if(route!=='duplicate'&&!owned&&original.has(path))throw Error(tr('为保留演示资源，请在本机 SDK 中移动或删除原始文件','Use the local SDK to move or delete sample files'))
    if(route==='trash'){
        if(['main.bid','bid.mod','assets','prefabs','sources'].includes(path))throw Error(tr('不能移除入口或资源根目录','Cannot remove the entry point or asset root'))
        if(current.stamp!==arg.stamp)throw Error(tr('文件已更改，请刷新工程','File changed. Refresh the project'))
        const entries=items()
        if(arg.revision)checkRevision(entries,arg.revision)
        const children=entries.filter(f=>f.path.startsWith(path+'/')).sort((a,b)=>a.path.length-b.path.length)
        if(children.length&&!arg.revision)throw Error(tr('请先确认目录内容','Confirm the folder contents first'))
        if(!owned&&children.some(f=>original.has(f.path)))throw Error(tr('请先创建工程副本','Create a project copy first'))
        const id=token(),size=children.reduce((sum,f)=>sum+(f.size||0),current.size||0)
        local.trash.set(id,{...current,time:Date.now(),size,children})
        for(const row of [current,...children])local.changes.set(row.path,null)
        return {id}
    }
    if(items().some(item=>item.path.startsWith(path+'/')))throw Error(tr('请先移走目录中的内容','Move folder contents out first'))
    check(destination,namesExcept(route==='rename'?path:undefined))
    if(current.kind!=='dir'&&ext(path)!==ext(destination))throw Error(tr('请保留文件类型','Keep the file type'))
    if(route==='rename')local.changes.set(path,null)
    const copy={...current,path:destination,original:false}
    if(current.kind==='scene'){
        const name=base(destination).slice(0,-4)
        if(!/^[A-Za-z_]\w*$/.test(name))throw Error(tr('无效的关卡名称','Invalid level name'))
        copy.data=enc.encode(text(current).replace(/\blevel\s+\w+/,'level '+name))
    }
    return update(copy)
}
export async function storeFolder(path,files) {
    const buffer=[]
    for(const {path:relative,file} of files)
        buffer.push({path:path+'/'+relative,mime:file.type,data:new Uint8Array(await file.arrayBuffer())})
    return commit(()=>{
        const known=namesExcept()
        const made=new Set()
        function add(item,folder=false) {
            mutate('create',{...item,folder},known)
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
                    throw Error(tr('移动后界面文件超过 128 KiB','Moved UI file exceeds 128 KiB'))
                save({path,revision:item.stamp,text:patch.text})
            }
        }
        /** Sources and destinations never intersect. Keep each tab's original
         * history with its file and keep checks in the same IDB transaction. */
        for(const [path,target] of moves){
            const current=get(path)
            if(!current||get(target)||(!owned&&original.has(path)))throw Error(tr('文件不可移动 · ','Cannot move file · ')+path)
            local.changes.set(path,null)
            update({...current,path:target,original:false})
            const records=history(path)
            local.history.delete(path)
            if(records.length)local.history.set(target,[...records,...history(target)].slice(0,32))
        }
    })
}
export function write(route,data){return commit(()=>mutate(route,data))}
