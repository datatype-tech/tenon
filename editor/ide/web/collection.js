import {state as S,act,$,el,btn,span,stem,bytes,guard,modified,toast,log} from './core.js'
import {ask,panel,confirm} from './dialogs.js'
import {items} from './store.js'
import {project,catalogue,create,retitle,remove} from './vault.js'
import {chooseProject,readDirectory} from './project-directory.js'
import {encode} from './archive.js'

function destination(id) {
    const next=new URL(location.href)
    if(id)next.searchParams.set('project',id)
    else next.searchParams.delete('project')
    return next.href
}
export async function current() {
    const id=new URL(location.href).searchParams.get('project')
    if(!id)return
    const record=await project(id)
    if(record)return record
    window.history.replaceState(null,'',destination())
    toast('这个浏览器中没有该项目，已打开子午庭','error')
}
async function leave(){
    if(modified().length){
        if(!await confirm('保存后切换工程','将在此浏览器保存当前工程的全部修改。','保存并切换'))return false
        if(!await act.save(true))return false
    }
    if(S.playing)await act.stop()
    return !modified().length
}
function unpack(bytes) {
    return new Promise((resolve,reject)=>{
        const worker=new Worker(new URL('archive-worker.js',import.meta.url),{type:'module'})
        const finish=error=>{worker.terminate();clearTimeout(timer);if(error)reject(Error(error))}
        const timer=setTimeout(()=>finish('读取超时，请拆分工程后重试'),60000)
        worker.onmessage=({data})=>{
            finish(data.error)
            if(!data.error)resolve(data.entries)
        }
        worker.onerror=e=>finish('读取 ZIP 失败 · '+(e.message||'请检查文件'))
        worker.postMessage(bytes,[bytes.buffer])
    })
}
async function title(prompt,suggestion,help) {
    const name=await ask(prompt,suggestion,help,'确定')
    if(!name)return
    if(!/^[^\\/:*?"<>|\x00-\x1f]{1,64}$/.test(name)||name.startsWith('.'))throw Error('请使用 1–64 字的工程名，避免路径分隔符')
    return name
}
async function make(type,file) {
    const folder=type==='folder',input=type==='zip'
    if(input&&file.size>128*1024*1024)throw Error('请选择不超过 128 MiB 的 ZIP')
    const suggested=folder?file.name:input?stem(file.name):type==='copy'?S.project.title+' 副本':type==='scene'?'My Gallery':type==='motion'?'Rehearsal':'Meridian'
    const message=folder?'将磁盘工程读取为独立副本。浏览器内的修改仅保存到项目库。':
        '保存在当前浏览器，每个工程独立保存。清理网站数据前请导出 ZIP。'
    const name=await title(input||folder?'导入工程':'新建工程',suggested,message)
    if(!name||!await leave())return
    let data
    toast('正在准备工程…')
    if(folder){
        const meta=await create(name,await readDirectory(file))
        return location.assign(destination(meta.id))
    }
    if(input)data=new Uint8Array(await file.arrayBuffer())
    else if(type==='copy')data=encode(items())
    else{
        const doc=type==='scene'||type==='motion'
        const response=await fetch(doc?type+'.json':'Meridian.zip')
        if(!response.ok)throw Error('未能读取模板')
        if(doc){
            const enc=new TextEncoder()
            data=encode(Object.entries(await response.json()).map(([path,source])=>({path,
                data:typeof source==='string'?enc.encode(source):Uint8Array.from(atob(source.base64),c=>c.charCodeAt(0))})))
        }else data=new Uint8Array(await response.arrayBuffer())
    }
    const entries=await unpack(data)
    const meta=await create(name,entries)
    location.assign(destination(meta.id))
}
function upload(){
    const input=$('project-zip')
    input.value=''
    input.onchange=guard(()=>input.files.length&&make('zip',input.files[0]))
    input.click()
}
async function change(meta) {
    const next=await title('修改工程名',meta.title,'只更改项目库里的显示名称。')
    if(next&&meta.title!==next){
        await retitle(meta.id,next)
        if(meta.id===S.project.localId){S.project.title=next;$('title').textContent=next}
    }
    return library()
}
async function erase(meta) {
    if(await confirm('删除「'+meta.title+'」','浏览器内的工程文件、保存历史和回收站会被永久移除，请先导出备份。','删除此工程',true)){
        await remove(meta.id)
        log('已删除浏览器工程 · '+meta.title)
    }
    return library()
}
export async function library(){
    const docs=await catalogue()
    const body=el('div','stack project-hub')
    const options=el('div','project-choices')
    const close=key=>$('modal').close(key)
    for(const [key,glyph,name,detail] of [
        ['scene','Aperture','序厅','从可编辑场景开始'],['meridian','Sun','子午庭','完整游戏示例'],
        ['motion','Activity','排练场','角色与动作图'],
        ['folder','FolderInput','导入文件夹','从磁盘读取副本'],
        ['zip','FolderOpen','导入 ZIP','打开已有的工程'],['copy','CopyPlus','复制当前','保留已保存的内容']]){
        const b=btn(glyph,name,()=>close(key),'','stack',21)
        b.dataset.new=key
        b.append(span(name,'bright'),span(detail,'small muted'))
        options.append(b)
    }
    const list=el('div','stack scroller')
    const all=[{id:'',title:'Meridian'},...docs.sort((a,b)=>b.time-a.time)]
    for(const meta of all){
        const current=meta.id===(S.project.localId||'')
        const row=el('div','row project-row')
        row.dataset.project=meta.id
        const info=btn(current?'CircleCheck':'Folder',meta.title,()=>close('open:'+meta.id),'','fill',17)
        info.disabled=current
        const label=el('div','stack fill')
        label.append(span(meta.title+(current?' · 当前':''),'truncate bright'),
            span(meta.id?new Date(meta.time).toLocaleDateString("zh-CN")+' 创建  ·  初始大小 '+bytes(meta.size):'内置示例 · 保留你的修改','small muted'))
        info.append(label);row.append(info)
        if(meta.id){
            row.append(btn('Pencil','修改工程名',()=>close('rename:'+meta.id),'','square',15))
            if(!current)row.append(btn('Trash2','删除项目',()=>close('remove:'+meta.id),'','square',15))
        }
        list.append(row)
    }
    body.append(options,el('h3','','此浏览器中的工程'),list,
        el('p','small muted','项目仅保存在本机。用「导出」下载 ZIP，可在另一台设备继续编辑。'))
    const answer=await panel('项目库',body,[],'collection')
    if(!answer)return
    const [action,id]=answer.split(':')
    const meta=all.find(x=>x.id===id)
    if(action==='open'){if(meta&&await leave())location.assign(destination(id));return}
    if(action==='rename')return change(meta)
    if(action==='remove')return erase(meta)
    if(action==='folder')return chooseProject(file=>make('folder',file))
    if(action==='zip')return upload()
    return make(action)
}
