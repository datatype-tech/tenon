// Overlay for the public sample only. A single IndexedDB transaction compares
// the last revision and writes the new data across all changed tabs.
import {state as S,ext,base,dir,log,toast} from './core.js'
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})
const token=()=>crypto.randomUUID()
const kinds={script:'bid',scene:'tnm',prefab:'tnpf',json:'json gltf',text:'txt md tml toml csv',motion:'tnam',nav:'tnav',
    code:'js mjs html css wgsl glsl vert frag comp',config:'mod',image:'jpg jpeg png webp gif avif bmp',texture:'hdr exr tga dds ktx2 tvt',
    model:'glb obj',video:'webm mp4',audio:'mp3 wav ogg flac m4a',font:'ttf otf woff woff2',data:'tgi tnr bin tns'}
const editable=new Set(['script','scene','prefab','json','motion','text','code','nav','config'])
let db,local={changes:new Map(),trash:new Map(),history:new Map()},original,build
export const items=()=>[...new Map([...original,...local.changes]).values()].filter(Boolean)
export const cleanAssets=()=>![...local.changes.keys()].some(path=>path.startsWith('assets/')&&!path.endsWith('.tnm'))
export const get=path=>local.changes.has(path)?local.changes.get(path):original.get(path)
export const metadata=entry=>{const {data,...rest}=entry;return rest}
export const text=entry=>dec.decode(entry.data).replace(/\r\n/g,'\n')
export const history=path=>local.history.get(path)||[]
export const trash=()=>[...local.trash].reverse().map(([id,item])=>({id,path:item.path,size:item.size,time:item.time}))

export async function setup(entries,binaries) {
    original=new Map(entries.map(e=>[e.path,{...e,data:binaries[e.path]}]))
    build='sample.1.'+get('bid.mod').stamp
    try {
        db=await new Promise((resolve,reject)=>{
            const open=indexedDB.open('tenon-samples',1)
            open.onupgradeneeded=()=>open.result.createObjectStore('projects')
            open.onsuccess=()=>resolve(open.result)
            open.onerror=()=>reject(open.error)
        })
        await commit(()=>{})
    }catch{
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
            local=read.result||{changes:new Map(),history:new Map(),trash:new Map()}
            previous=read.result?structuredClone(local):previous
            try {response=fn();store.put(local,build)}
            catch(e){tx.abort();reject(e)}
        }
        tx.onabort=()=>{local=previous;reject(tx.error||Error('浏览器存储失败'))}
        tx.oncomplete=()=>resolve(response)
    })
}
function check(path) {
    if(typeof path!=='string'||!path||path.length>1024||path.split('/').some(p=>!p||p.startsWith('.')||
        ['build','node_modules','$sdk','__proto__','prototype','constructor'].includes(p)||/[\\:\x00-\x1f<>"?*|]/.test(p)))
        throw Error('无效的相对路径')
    if(get(path))throw Error('目标已存在')
    if(dir(path)&&get(dir(path))?.kind!=='dir')throw Error('请先创建上级目录')
}
function update(item) {
    const {path,data}=item
    if(item.kind!=='dir'&&data.byteLength>32*1024*1024)throw Error('在线演示单个文件最多 32 MiB')
    if(item.editable&&data.byteLength>4*1024*1024)throw Error('文本文件不能超过 4 MiB')
    if(item.editable)text(item)
    const row={...item,stamp:token(),size:data?.byteLength||0}
    local.changes.set(path,row)
    return {...metadata(row),revision:row.stamp}
}
function save({path,revision,text}) {
    const current=get(path)
    if(!current?.editable||current.stamp!==revision)throw Object.assign(Error('版本已改变，请刷新后再试'),{status:409})
    const result=update({...current,data:enc.encode(text)})
    local.history.set(path,[{id:token(),size:current.size,data:current.data,time:Date.now()},...history(path)].slice(0,32))
    return result
}
function mutate(route,arg) {
    const {path,destination}=arg
    if(route==='save')return arg.files.map(save)
    if(route==='create'||route==='upload'){
        check(path)
        const kind=arg.folder?'dir':Object.keys(kinds).find(key=>kinds[key].split(' ').includes(ext(path)))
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
    if(route!=='duplicate'&&original.has(path))throw Error('为保留演示资源，请在本机 SDK 中移动或删除原始文件')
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
export function write(route,data){return commit(()=>mutate(route,data))}
