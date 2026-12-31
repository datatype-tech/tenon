import {state as S,act,$,el,btn,span,stem,bytes,guard,modified,toast,log} from './core.js'
import {tr} from './project-language.js'
import {unpack} from './project-import.js'
import {changeLanguage} from './language-menu.js'
import {ask,panel,confirm} from './dialogs.js'
import {readyItems} from './store.js'
import {project,catalogue,create,retitle,remove} from './vault.js'
import {chooseProject,readDirectory} from './project-directory.js'
import {encode} from './archive.js'
import {gallery,hasTemplate,localProjects,suggest,templateBytes} from './template-gallery.js'

function destination(id) {
    const next=new URL(location.href)
    next.searchParams.delete('template')
    if(id)next.searchParams.set('project',id)
    else next.searchParams.delete('project')
    return next.href
}
export async function current() {
    const query=new URL(location.href).searchParams
    const id=query.get('project'),template=query.get('template')
    if(!id){
        if(template&&template!=='meridian'&&hasTemplate(template)){
            const open=async()=>{
                const stored=(await catalogue()).find(item=>item.shortcut&&item.template===template)
                const previous=stored&&await project(stored.id)
                if(previous)return previous
                const entries=await unpack(await templateBytes(template))
                const meta=await create(suggest(template),entries,template,true)
                return {meta,entries}
            }
            const record=navigator.locks?await navigator.locks.request('tenon-library-'+template,open):await open()
            window.history.replaceState(null,'',destination(record.meta.id))
            return record
        }
        return
    }
    const record=await project(id)
    if(record)return record
    window.history.replaceState(null,'',destination())
    toast(tr('这个浏览器中没有该项目，已打开子午庭','Project unavailable in this browser. Opened Meridian.'),'error')
}
async function leave(){
    if(modified().length){
        if(!await confirm(tr('保存后切换工程','Save changes?'),tr('将在此浏览器保存当前工程的全部修改。',
            'Save all changes in this browser before switching projects.'),tr('保存并切换','Save and switch'),false,tr('取消','Cancel')))return false
        if(!await act.save(true))return false
    }
    if(S.playing)await act.stop()
    return !modified().length
}
async function title(prompt,suggestion,help) {
    const name=await ask(prompt,suggestion,help,tr('确定','OK'),undefined,tr('取消','Cancel'))
    if(!name)return
    if(!/^[^\\/:*?"<>|\x00-\x1f]{1,64}$/.test(name)||name.startsWith('.'))throw Error(tr('请使用 1–64 字的工程名，避免路径分隔符',
        'Use 1–64 characters and avoid path separators.'))
    return name
}
async function make(type,file) {
    const folder=type==='folder',input=type==='zip'
    if(input&&file.size>128*1024*1024)throw Error(tr('请选择不超过 128 MiB 的 ZIP','Choose a ZIP of at most 128 MiB.'))
    const suggested=folder?file.name:input?stem(file.name):type==='copy'?S.project.title+tr(' 副本',' copy'):suggest(type)
    const message=folder?tr('将磁盘工程读取为独立副本。浏览器内的修改仅保存到项目库。',
        'Import a separate copy. Edits stay in this browser.'):
        tr('保存在当前浏览器，每个工程独立保存。清理网站数据前请导出 ZIP。',
            'This project stays in your browser. Export a ZIP before clearing site data.')
    const name=await title(input||folder?tr('导入工程','Import project'):tr('新建工程','New project'),suggested,message)
    if(!name||!await leave())return
    let data
    toast(tr('正在准备工程…','Preparing project…'))
    if(folder){
        const meta=await create(name,await readDirectory(file))
        return location.assign(destination(meta.id))
    }
    if(input)data=new Uint8Array(await file.arrayBuffer())
    else if(type==='copy')data=encode(await readyItems())
    else data=await templateBytes(type)
    const entries=await unpack(data)
    const meta=await create(name,entries,type==='copy'?S.project.template:input?undefined:type)
    location.assign(destination(meta.id))
}
function upload(){
    const input=$('project-zip')
    input.value=''
    input.onchange=guard(()=>input.files.length&&make('zip',input.files[0]))
    input.click()
}
async function change(meta) {
    const next=await title(tr('修改工程名','Rename project'),meta.title,tr('只更改项目库里的显示名称。','Only the displayed name will change.'))
    if(next&&meta.title!==next){
        await retitle(meta.id,next)
        if(meta.id===S.project.localId){S.project.title=next;$('title').textContent=next}
    }
    return library()
}
async function erase(meta) {
    if(await confirm(tr('删除「'+meta.title+'」','Delete “'+meta.title+'”?'),
        tr('浏览器内的工程文件、保存历史和回收站会被永久移除，请先导出备份。',
            'All local files, history and trash will be permanently deleted. Export a copy first.'),
        tr('删除此工程','Delete project'),true,tr('取消','Cancel'))){
        await remove(meta.id)
        log(tr('已删除浏览器工程 · ','Deleted browser project · ')+meta.title)
    }
    return library()
}
export async function library(){
    const docs=await catalogue()
    const body=el('div','project-hub')
    const options=el('div','project-choices')
    const close=key=>$('modal').close(key)
    for(const [key,glyph,name,detail] of [
        ['folder','FolderInput',tr('导入文件夹','Import folder'),tr('从磁盘读取副本','Read a copy from disk')],
        ['zip','FolderOpen',tr('导入 ZIP','Import ZIP'),tr('打开已有的工程','Open an existing project')],
        ['copy','CopyPlus',tr('复制当前','Duplicate'),tr('保留已保存的内容','Keep saved changes')]]){
        const b=btn(glyph,name+' · '+detail,()=>close(key),name,'',16)
        b.dataset.new=key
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
        const date=new Date(meta.time).toLocaleDateString(tr('zh-CN','en-GB'))
        const detail=meta.id?date+tr(' 创建  ·  初始大小 ','  ·  ')+bytes(meta.size):tr('内置示例 · 保留你的修改','Built in · Saves edits')
        label.append(span(meta.title+(current?tr(' · 当前',' · Current'):''),'truncate bright'),span(detail,'small muted'))
        info.append(label);row.append(info)
        if(meta.id){
            row.append(btn('Pencil',tr('修改工程名','Rename project'),()=>close('rename:'+meta.id),'','square',15))
            if(!current)row.append(btn('Trash2',tr('删除项目','Delete project'),()=>close('remove:'+meta.id),'','square',15))
        }
        list.append(row)
    }
    body.append(localProjects(list,options,all.length),gallery(close),
        el('p','small muted',tr('工程保存在当前浏览器。清理网站数据或切换设备前，请用「导出」下载 ZIP。',
            'Projects stay in this browser. Export a ZIP before clearing site data or switching devices.')))
    body.lang=tr('zh-CN','en')
    const answer=panel(tr('项目库','Project library'),body,[],'collection',tr('关闭','Close'))
    const name=tr('English','简体中文')
    const lang=btn('Languages',name,()=>close('language'),name,'project-language',15)
    $('modal').querySelector('.modal-header h2').after(lang)
    const result=await answer
    if(result==='language')return await changeLanguage(true)||library()
    if(!result)return
    const [action,id]=result.split(':')
    const meta=all.find(x=>x.id===id)
    if(action==='open'){if(meta&&await leave())location.assign(destination(id));return}
    if(action==='rename')return change(meta)
    if(action==='remove')return erase(meta)
    if(action==='folder')return chooseProject(file=>make('folder',file))
    if(action==='zip')return upload()
    return make(action)
}
