import {tr,state as S,act,file,dirty,modified,tabFor,toast,query,api,createAsset,base,blob,
    el,span,emit,textOf} from './core.js'
import {ask,chooser,panel,confirm} from './dialogs.js'
import {listEntries,lookup,erase} from './journal.js'
import {flush} from './drafts.js'
import {replace} from './editor.js'

/** Browser recovery never overwrites a path created elsewhere while a dialog was open. */
async function createCopy(name,text){
    const path=await ask(tr('将草稿保存为新文件','Save draft as new file'),name,tr('请输入项目相对路径。已有文件会保留。','Enter a project-relative path. Existing files are preserved.'),tr('创建文件','Create file'))
    if(!path)return
    await createAsset({path,text})
    await act.refresh()
    return path
}

/** An external deletion can happen with or without a previous tree refresh. */
export async function missing(t,manual){
    if(!S.tabs.includes(t))return
    t.conflict=true
    t.removed=true
    act.sync()
    if(dirty(t))await flush(t,true)
    if(!manual||!S.tabs.includes(t))return false
    const path=t.path
    const choice=await panel(tr('文件已从磁盘移除','File removed from disk'),el('p','dialog-text',path+tr(' 的内容仍保留在编辑器中。',' is still open in the editor.')),
        [['',tr('关闭','Close')],['download',tr('下载副本','Download copy'),'solid','Download'],['save',tr('另存为…','Save as…'),'primary']])
    if(!choice||!S.tabs.includes(t)||t.path!==path)return false
    if(t.fields?.size&&!await act.flushScene([t]))return false
    const text=textOf(t)
    if(choice==='download'){blob(text,base(path));return false}
    const saved=await createCopy(path,text)
    if(!saved)return false
    if(saved===path)await act.checkDisk(t)
    else await act.open(saved)
    toast(tr('已创建 · ','Created · ')+saved)
    return saved===path&&!dirty(t)
}

export async function exists(path){
    const data=await api('tree')
    return data.items.some(item=>item.path===path)
}

async function restore(item,copy){
    let path=item.name,created=false
    if(!await exists(path)){
        path=await createCopy(path,copy.text)
        if(!path)return
        created=true
    }else if(!file(path))await act.refresh()
    const t=await act.open(path)
    if(!t?.editable||!S.tabs.includes(t))throw Error(tr('该文件无法写入','Cannot write this file'))
    if(dirty(t)){
        if(item.own&&textOf(t)===copy.text)return
        throw Error(tr('当前文档已有未保存的修改，请先保存或下载草稿','Save or download your pending draft first'))
    }
    if(copy.fields?.size&&t.kind!=='scene')throw Error(tr('检查器草稿需要恢复到场景文件','Restore inspector drafts to a scene file'))
    if(!created){
        const remote=await api(query('document',path))
        if(!S.tabs.includes(t)||t.path!==path||dirty(t)||t.revision!==remote.revision)
            throw Error(tr('文件已经变化，请刷新工程后重试','File changed. Refresh the project and try again.'))
        t.conflict=!!copy.conflict||copy.revision!==remote.revision
        if(t.conflict)t.mergeBase=copy.base
        replace(t,copy.text,'input.recover')
    }
    if(copy.fields?.size){
        t.fields=structuredClone(copy.fields)
        t.fieldSource=copy.fieldSource
        t.fieldVersion=(t.fieldVersion||0)+1
        emit('fields',t)
    }
    if(dirty(t))await flush(t,true)
    if(S.tabs.includes(t))act.activate(t)
}

async function inspect(item){
    const value=await lookup(item.id)
    if(!value)throw Error(tr('草稿已被保存或清除，请重新打开列表','Draft saved or cleared. Reopen the list.'))
    const fields=value.fields?.size||0
    const body=el('div','stack')
    body.append(span(item.name,'truncate'),span(new Date(value.time).toLocaleString()+' · '+
        value.text.length+tr(' 字符',' characters')+(fields?' · '+fields+tr(' 个实体属性',' entity properties'):''),'muted'))
    const preview=el('textarea')
    preview.readOnly=true
    preview.rows=12
    preview.value=value.text.slice(0,64000)
    body.append(preview)
    const active=item.own&&dirty(tabFor(item.name))
    const result=await panel(tr('查看本机草稿','View local drafts'),body,[
        ['',tr('取消','Cancel')],!active&&['erase',tr('清除','Clear'),'solid danger'],
        ['download',tr('下载','Download'),'solid','Download'],['restore',active?tr('转到文档','Go to document'):tr('恢复…','Restore…'),'primary']
    ].filter(Boolean))
    if(result==='download'){
        blob(value.text,base(item.name))
        if(fields)blob(JSON.stringify([...value.fields],null,2),base(item.name)+'.fields.json')
    }
    if(result==='restore')await restore(item,value)
    if(result==='erase'&&await confirm(tr('清除本机草稿','Clear local draft'),item.name+tr(' 的这份草稿将被删除。磁盘文件会保留。',' will be deleted from local drafts. The disk file will stay in place.'),tr('清除','Clear'),true)){
        if(item.own&&dirty(tabFor(item.name))||!await erase(item,value.time))
            throw Error(tr('草稿已改变，请重新查看','Draft changed. Review it again.'))
        toast(tr('已清除草稿','Draft cleared'))
    }
}

export async function drafts(){
    await Promise.all(modified().map(t=>flush(t,true)))
    const rows=await listEntries()
    if(!rows.length)return toast(tr('当前工程没有本机草稿','No local drafts for this project'))
    chooser(tr('本机草稿','Local drafts'),filter=>rows.filter(row=>row.name.toLowerCase().includes(filter.toLowerCase()))
        .map(row=>({label:row.name,detail:(row.own?tr('本窗口','This window'):tr('其他窗口','Other window'))+(file(row.name)?'':tr(' · 文件缺失',' · File missing')),
            icon:'History',run:()=>inspect(row)})),tr('搜索草稿路径','Search draft paths'))
}
