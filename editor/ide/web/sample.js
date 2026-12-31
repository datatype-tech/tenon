import {unzipSync} from './vendor.js'
import {tr,state as S,act,blob,base,toast,demo,log,modified,el,span,btn,ext,guard} from './core.js'
import {canSelect,saveDirectory} from './project-directory.js'
import {hasTemplate,identify,suggest,templateBytes} from './template-gallery.js'
import {current,library} from './collection.js'
import {encode} from './archive.js'
import {menu} from './dialogs.js'
import {stage} from './stage.js'
import {sampleEffect} from './fx-sample.js'
import {relocate} from './move-preview.js'
import {updateLinks} from './sample-graph.js'
import {initialEntries,pageURL,tileURL,materialize} from './sample-bytes.js'
import {setup,get,items,readyItems,cleanAssets,metadata,text,history,trash,previewTrash,write} from './store.js'

const cache=new Map()
let tree,docs,snapshot,graph
async function load(name,bytes=false) {
    const response=await fetch(name)
    if(!response.ok)throw Error(tr('演示文件加载失败 · ','Demo file failed to load · ')+name)
    return bytes?new Uint8Array(await response.arrayBuffer()):response.json()
}
function doc(path) {
    if(path.startsWith('$sdk/')) {
        const code=docs[path]
        if(code===undefined)throw Error(tr('未找到 SDK 文件','SDK file missing'))
        return {path,kind:ext(path)==='bid'?'script':'text',editable:false,text:code,size:new Blob([code]).size,eol:'LF'}
    }
    const entry=get(path)
    if(!entry?.editable)throw Error(tr('此文件不支持文本编辑','Cannot edit this file as text'))
    return {...metadata(entry),text:text(entry),revision:entry.stamp,eol:entry.eol||'LF'}
}
function sampleURL(route,path,extra) {
    const entry=get(path)
    if(route==='thumbnail')return extra?.tile&&tileURL(entry)||entry?.thumbnail||'mark.svg'
    const sdk=path.startsWith('$sdk/')
    if(!sdk&&!entry)return ''
    if(route==='media'&&!['font','audio','video','image'].includes(entry?.kind))return ''
    if(route==='media'&&extra?.tile&&pageURL(entry)&&!entry.data)return tileURL(entry)||'mark.svg'
    if(!entry?.data&&pageURL(entry))return pageURL(entry)
    const key=path+':'+route+':'+entry?.stamp
    if(cache.has(key))return cache.get(key)
    const mime=route==='media'?entry.mime||'application/octet-stream':'application/octet-stream'
    const href=URL.createObjectURL(new Blob([sdk?docs[path]:entry.data],{type:mime}))
    cache.set(key,href)
    return href
}
async function downloadProject() {
    if(modified().length&&!await act.save(true))return
    blob(encode(await readyItems()),S.project.title+'.zip','application/zip')
}
function sampleExport(){
    const key=S.project.template||(S.project.meridian?'meridian':S.project.motion?'motion':'')
    const original=async()=>blob(await templateBytes(key),suggest(key)+'-Original.zip','application/zip')
    menu(document.getElementById('export'),[
        S.tab?.sequence?.data&&['Film',tr('导出当前时间轴…','Export timeline…'),S.tab.sequence.export],
        ['Package',tr('下载当前工程 · ZIP','Download project · ZIP'),downloadProject],
        canSelect()&&['FolderDown',tr('另存工程文件夹','Save project folder as'),saveDirectory],['Folders',tr('打开浏览器项目库','Open browser library'),library],
        hasTemplate(key)&&['Download',tr('下载原始示例','Download original sample'),original],
        ['Info',tr('编译与发布说明','Build and publish guide'),()=>act.localNotice()]])
}
export async function install(){
    if(!demo)throw Error(tr('需要静态示例','Static example required'))
    const playAssets=()=>items().filter(f=>f.kind!=='dir'&&f.path.startsWith('assets/')).map(f=>[f.path,f.data])
    const sampleBytes=async path=>{
        const entry=get(path)
        if(!entry||entry.kind==='dir')throw Error(tr('找不到资源','Missing asset'))
        await materialize([entry])
        return entry.data
    }
    Object.assign(act,{relocate,sampleBytes,sampleURL,sampleExport,playAssets,readyItems,library,downloadProject})
    const [index,record]=await Promise.all([load('tree.json'),current()])
    const {templates,startup,...baseTree}=index
    if(record){
        const {meta,entries}=record
        const template=meta.template||await identify(entries,templates)
        tree={...baseTree,template,localId:meta.id,id:'project.'+meta.id,title:meta.title}
        await setup(entries,null,meta.id)
        graph={nodes:[],edges:[],issues:[]}
    }else {
        tree=baseTree
        for(const row of tree.items)row.original=true
        if(startup)await setup(initialEntries(tree.items,startup))
        else await setup(tree.items,unzipSync(await load('Meridian.zip',true)))
    }
}
export async function serve(route,data,signal) {
    const url=new URL(route,location.href)
    const params=url.searchParams,path=params.get('path'),cmd=url.pathname.split('/').at(-1)
    switch(cmd){
        case 'tree':{
            const meridian=!!get('game/meridian.bid')&&!!get('assets/Atrium.tnm')
            const motion=!meridian&&!!get('assets/Rehearsal.tnm')&&!!get('assets/Courier.tnam')
            const preset=hasTemplate(tree.template)&&!['scene','meridian','motion'].includes(tree.template)?tree.template:''
            return {...tree,meridian,motion,preset,items:items().map(metadata)}
        }
        case 'sdk':return docs??=await load('sdk.json')
        case 'graph':return updateLinks(graph??=await load('graph.json'))
        case 'sources':return {files:Object.fromEntries(items().filter(f=>f.editable).map(f=>[f.path,text(f)]))}
        case 'document':
            if(path.startsWith('$sdk/'))docs??=await load('sdk.json')
            return doc(path)
        case 'physics':return stage({...data,path:'',physics:true},signal)
        case 'effects':return sampleEffect(data,signal)
        case 'cluster':return (await import('./sample-cluster.js')).bakeInWorker(data,signal)
        case 'model':return stage({...data,model:true},signal)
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
        default:throw Error(tr('此操作需要本机 Tenon SDK','This action needs the local Tenon SDK'))
    }
    if(cmd==='duplicate')await readyItems()
    return write(cmd,data)
}
