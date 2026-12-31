/** The browser stores a snapshot. It never keeps a persistent write handle. */
import {tr,act,state as S,el,guard,modified,toast,bytes,log} from './core.js'
import {clean,kindOf,projectTree,valid} from './archive.js'
import {readyItems} from './store.js'
import {ask} from './dialogs.js'

export const canSelect=()=>typeof window.showDirectoryPicker==='function'
export async function chooseProject(open){
    if(canSelect()){
        let handle
        try{handle=await window.showDirectoryPicker({id:'tenon-open',mode:'read'})}
        catch(e){if(!['NotSupportedError','SecurityError'].includes(e.name))throw e}
        if(handle)return open(handle)
    }
    const input=el('input')
    input.type='file';input.multiple=true
    if(!('webkitdirectory' in input))throw Error(tr('浏览器不支持文件夹选择，请导入 ZIP','Folder picker unavailable. Import a ZIP instead'))
    input.webkitdirectory=true
    input.onchange=guard(()=>{
        if(!input.files.length)return
        const files=[...input.files]
        return open({name:files[0].webkitRelativePath.split('/')[0],files})
    })
    input.click()
}
export async function readDirectory(folder){
    const tree=projectTree()
    let count=0,size=0
    function check(path){
        if(!valid(path))throw Error(tr('无效的工程路径 · ','Invalid project path · ')+path)
        if(++count>4096)throw Error(tr('工程目录与文件合计超过 4096 项','More than 4096 folders and files'))
    }
    async function read(path,file){
        const kind=kindOf(path)
        if(!kind)throw Error(tr('不支持此工程文件 · ','Unsupported project file · ')+path)
        size+=file.size
        if(file.size>32*1024**2||size>128*1024**2)throw Error(tr('单文件最大 32 MiB，合计最大 128 MiB','32 MiB per file and 128 MiB total'))
        if(count%100===0)toast(tr('正在导入 · ','Importing · ')+count+tr(' 项 · ',' items · ')+bytes(size))
        tree.push(path,kind,new Uint8Array(await file.arrayBuffer()))
    }
    async function walk(handle,prefix){
        for await(const child of handle.values()){
            const path=prefix+child.name
            if(!clean(path))continue
            check(path)
            if(child.kind==='directory'){
                tree.push(path,'dir',new Uint8Array())
                await walk(child,path+'/')
            }else await read(path,await child.getFile())
        }
    }
    if(folder.files){
        const root=folder.name+'/'
        for(const file of folder.files){
            if(!file.webkitRelativePath.startsWith(root))throw Error(tr('请只选择一个工程文件夹','Choose a single project folder'))
            const path=file.webkitRelativePath.slice(root.length)
            if(!clean(path))continue
            check(path);await read(path,file)
        }
    }else await walk(folder,'')
    return tree.finish()
}
function safe(name){
    return name&&!name.includes('/')&&valid(name)&&!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
}
async function absent(parent,name){
    try{await parent.getFileHandle(name)}
    catch(e){
        if(e.name==='NotFoundError')return
        if(e.name!=='TypeMismatchError')throw e
    }
    throw Error(tr('已存在同名文件或目录 · ','File or folder exists · ')+name+tr('。请选择新名称','. Choose a new name'))
}
export async function writeDirectory(parent,name,entries){
    if(!safe(name))throw Error(tr('请填写新的文件夹名称','Enter a new folder name'))
    for(const f of entries){
        if(!valid(f.path)||!f.path.split('/').every(safe))throw Error(tr('请先修改文件名 · ','Rename the file first · ')+f.path)
    }
    await absent(parent,name)
    const dest=await parent.getDirectoryHandle(name,{create:true})
    for await(const entry of dest.values())throw Error(tr('目录中已有文件 · ','Folder already contains files · ')+entry.name)
    let count=0
    /** Write the manifest last so an interrupted copy is not a runnable project. */
    const manifest=row=>Number(row.path==='bid.mod')
    for(const f of [...entries].sort((a,b)=>manifest(a)-manifest(b))){
        const parts=f.path.split('/'),filename=parts.pop()
        let dir=dest
        for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:true})
        if(f.kind==='dir'){
            await dir.getDirectoryHandle(filename,{create:true})
            continue
        }
        await absent(dir,filename)
        const file=await dir.getFileHandle(filename,{create:true})
        const out=await file.createWritable()
        try{await out.write(f.data);await out.close()}
        catch(e){await out.abort().catch(()=>{});throw e}
        if(++count%50===0)toast(tr('正在另存 · ','Saving copy · ')+count+tr(' 个文件',' files'))
    }
    return count
}
export async function saveDirectory(){
    const dest=await window.showDirectoryPicker({id:'tenon-save',mode:'readwrite'})
    const name=await ask(tr('另存工程文件夹','Save project folder as'),S.project.title,
        tr('将在 ','Create a new folder in ')+dest.name+tr(' 中创建新文件夹。保留原工程，不覆盖同名项目。','. Existing projects are preserved.'),tr('另存','Save as'))
    if(!name||modified().length&&!await act.save(true))return
    let count
    try{count=await writeDirectory(dest,name,await readyItems())}
    catch(e){
        log(tr('未完成另存，请检查输出目录。当前浏览器工程仍然保留。','Could not finish saving. Check the output folder. Your browser project is still here.'),'warning')
        throw e
    }
    toast(tr('已另存 ','Saved copy of ')+dest.name+'/'+name+' · '+count+tr(' 个文件',' files'))
}
