import {$,act,api,query,join,bytes,toast,demo,log,guard} from './core.js'
import {confirm,menu} from './dialogs.js'

const maxFiles=2048
const ignored=name=>name.startsWith('.')||name.startsWith('build-')||
    ['build','node_modules','out','dist','release','target','__pycache__'].includes(name)
async function walk(entry,inside,files) {
    if(ignored(entry.name))return
    if(entry.isFile){
        if(files.length>=maxFiles)throw Error('每个目录最多包含 2048 个文件')
        const file=await new Promise((ok,no)=>entry.file(ok,no))
        files.push({path:join(inside,entry.name),file})
        return
    }
    const reader=entry.createReader()
    for(;;){
        const entries=await new Promise((ok,no)=>reader.readEntries(ok,no))
        if(!entries.length)return
        for(const e of entries)await walk(e,join(inside,entry.name),files)
    }
}
async function send(path,files) {
    if(demo){
        const {storeFolder}=await import('./store.js')
        return storeFolder(path,files)
    }
    const manifest=files.map(({path,file})=>({path,size:file.size}))
    const header=new TextEncoder().encode(JSON.stringify(manifest))
    const length=new DataView(new ArrayBuffer(4))
    length.setUint32(0,header.length,true)
    return api(query('folder',path),new Blob([length,header,...files.map(f=>f.file)]))
}
async function importFolder(target,files) {
    if(!files.length)throw Error('没有可导入的文件')
    const root=files[0].path.split('/')[0]
    if(!root||files.some(f=>!f.path.startsWith(root+'/')))throw Error('请逐个目录导入')
    const path=join(target,root)
    const size=files.reduce((n,{file})=>n+file.size,0)
    if(size>(demo?64:512)*1024*1024||files.length>maxFiles)throw Error('目录超过导入上限 · 2048 个文件，'+(demo?64:512)+' MiB')
    if(!await confirm('导入目录',path+'\n'+files.length+' 个文件 · '+bytes(size)+
        '\n\n保留子目录和文件名，跳过隐藏项及生成目录。若名称冲突或格式不支持，将取消整个目录的导入。','导入'))return
    const entries=files.map(f=>({...f,path:f.path.slice(root.length+1)}))
    $('message').textContent='正在导入 '+root+'…'
    try{
        await send(path,entries)
        await act.refresh()
        act.folder(path)
        log('已导入 '+files.length+' 个文件 · '+path)
        toast('已导入 '+path+' · '+bytes(size))
    }finally{$('message').textContent=''}
}
export async function dropped(transfer,target){
    // Native drag items are only readable synchronously inside the drop event.
    const files=Array.from(transfer.files)
    const entries=Array.from(transfer.items||[],item=>item.webkitGetAsEntry?.()).filter(Boolean)
    if(!entries.some(e=>e.isDirectory))return act.upload(files,target)
    for(const entry of entries){
        if(entry.isFile){
            await act.upload([await new Promise((ok,no)=>entry.file(ok,no))],target)
        }else{
            const group=[]
            await walk(entry,'',group)
            await importFolder(target,group)
        }
    }
}
export function folders(){
    const input=$('import-folder')
    let target
    act.chooseFolder=path=>{target=path;input.click()}
    act.importMenu=(path,anchor)=>menu(anchor,[
        ['FilePlus','导入文件…',()=>act.choose(path)],
        ['FolderPlus','导入文件夹…',()=>act.chooseFolder(path)]])
    input.onchange=guard(async()=>{
        const files=Array.from(input.files,file=>({file,path:file.webkitRelativePath}))
        input.value=''
        await importFolder(target,files.filter(({path})=>!path.split('/').some(ignored)))
    })
}
