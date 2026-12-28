import {unzipSync} from './vendor.js'
import {state as S,act,blob,base,toast,demo,log,modified,el,span,btn,ext,guard} from './core.js'
import {canSelect,saveDirectory} from './project-directory.js'
import {current,library} from './collection.js'
import {encode} from './archive.js'
import {menu} from './dialogs.js'
import {stage} from './stage.js'
import {relocate} from './move-preview.js'
import {updateLinks} from './sample-graph.js'
import {setup,get,items,cleanAssets,metadata,text,history,trash,previewTrash,write} from './store.js'

const cache=new Map()
let tree,docs,snapshot,graph
async function load(name,bytes=false) {
    const response=await fetch(name)
    if(!response.ok)throw Error('演示文件加载失败 · '+name)
    return bytes?new Uint8Array(await response.arrayBuffer()):response.json()
}
function doc(path) {
    if(path.startsWith('$sdk/')) {
        const code=docs[path]
        if(code===undefined)throw Error('未找到 SDK 文件')
        return {path,kind:ext(path)==='bid'?'script':'text',editable:false,text:code,size:new Blob([code]).size,eol:'LF'}
    }
    const entry=get(path)
    if(!entry?.editable)throw Error('此文件不支持文本编辑')
    return {...metadata(entry),text:text(entry),revision:entry.stamp,eol:entry.eol||'LF'}
}
function sampleURL(route,path) {
    const entry=get(path)
    if(route==='thumbnail')return entry?.thumbnail||'mark.svg'
    const sdk=path.startsWith('$sdk/')
    if(!sdk&&!entry)return ''
    if(route==='media'&&!['font','audio','video','image'].includes(entry?.kind))return ''
    const key=path+':'+route+':'+entry?.stamp
    if(cache.has(key))return cache.get(key)
    const mime=route==='media'?entry.mime||'application/octet-stream':'application/octet-stream'
    const href=URL.createObjectURL(new Blob([sdk?docs[path]:entry.data],{type:mime}))
    cache.set(key,href)
    return href
}
async function downloadProject() {
    if(modified().length&&!await act.save(true))return
    blob(encode(items()),S.project.title+'.zip','application/zip')
}
function sampleExport(){
    menu(document.getElementById('export'),[
        S.tab?.sequence?.data&&['Film','导出当前时间轴…',S.tab.sequence.export],
        ['Package','下载当前工程 · ZIP',downloadProject],
        canSelect()&&['FolderDown','另存工程文件夹',saveDirectory],['Folders','打开浏览器项目库',library],
        ['Download','下载原始示例',()=>{const a=el('a');a.download='Meridian-Original.zip';a.href='Meridian.zip';a.click()}],
        ['Info','编译与发布说明',()=>act.localNotice()]])
}
export async function install(){
    if(!demo)throw Error('需要静态示例')
    const playAssets=()=>items().filter(f=>f.kind!=='dir'&&f.path.startsWith('assets/')).map(f=>[f.path,f.data])
    Object.assign(act,{relocate,sampleURL,sampleExport,playAssets,library,downloadProject})
    const [index,record]=await Promise.all([load('tree.json'),current()])
    if(record){
        const {meta,entries}=record
        tree={...index,localId:meta.id,id:'project.'+meta.id,title:meta.title}
        await setup(entries,null,meta.id)
        graph={nodes:[],edges:[],issues:[]}
    }else {
        tree=index
        for(const row of index.items)row.original=true
        await setup(tree.items,unzipSync(await load('Meridian.zip',true)))
    }
}
export async function serve(route,data,signal) {
    const url=new URL(route,location.href)
    const params=url.searchParams,path=params.get('path'),cmd=url.pathname.split('/').at(-1)
    switch(cmd){
        case 'tree':{
            const meridian=!!get('game/meridian.bid')&&!!get('assets/Atrium.tnm')
            const motion=!meridian&&!!get('assets/Rehearsal.tnm')&&!!get('assets/Courier.tnam')
            return {...tree,meridian,motion,items:items().map(metadata)}
        }
        case 'sdk':return docs??=await load('sdk.json')
        case 'graph':return updateLinks(graph??=await load('graph.json'))
        case 'sources':return {files:Object.fromEntries(items().filter(f=>f.editable).map(f=>[f.path,text(f)]))}
        case 'document':
            if(path.startsWith('$sdk/'))docs??=await load('sdk.json')
            return doc(path)
        case 'model':return stage({...data,model:true})
        case 'scene':{
            if(!tree.localId&&data.path==='assets/Atrium.tnm'&&!data.changes&&!data.photo&&!data.film&&!data.camera&&!data.outline&&!data.force){
                snapshot??=await load('view.json')
                if(data.text===snapshot.text&&cleanAssets())return {...structuredClone(snapshot),snapshot:true}
            }
            return stage(data,signal)
        }
        case 'history':{
            if(!params.has('id'))return history(path).map(metadata)
            return {text:text(history(path).find(i=>i.id===params.get('id')))}
        }
        case 'trash':if(!data)return trash();if(data.preview)return previewTrash(data.path);break
        case 'upload':return write(cmd,{path,mime:data.type,data:new Uint8Array(await data.arrayBuffer())})
        case 'save':case 'duplicate':case 'create':case 'rename':case 'restore':break
        default:throw Error('此操作需要本机 Tenon SDK')
    }
    return write(cmd,data)
}
