import {referencesTo} from './link-sources.js'
import {scanLevels} from './levels.js'
import {createFilm} from './timeline-files.js'
import {$,state as S,act,api,query,request,toast,log,bytes,el,span,icon,demo,guard,base,ext,dir,stem,file,within,
    dirty,modified,join,blob,download,url} from './core.js'
import {recordAudio} from './audio-record.js'
import {createMotion} from './motion-data.js'
import {dropped,folders} from './folders.js'
import {menu,panel,ask,confirm} from './dialogs.js'
const scene=`level Stage {
    entity Camera { type=camera; pos=3,2.2,5; target=0,0.8,0; fov=36; }
    entity Sky { type=sky; zenith=0.3,0.47,0.75; horizon=0.84,0.88,0.95; ground=0.12,0.12,0.12; }
    entity Key { type=sun; direction=-0.4,-0.65,-0.3; color=1,0.85,0.68; intensity=2.4; angle=2.5; }
    entity Ground { type=plane; size=50,1,50; color=0.19,0.21,0.26; roughness=0.28; }
    entity Brass { type=material; color=0.86,0.52,0.21; metallic=0.82; roughness=0.16; }
    entity Sculpture { type=sphere; pos=0,0.8,0; size=1.6,1.6,1.6; material=Brass; }
}
`
const defaults={script:'logic.bid',scene:'Stage.tnm',dir:'NewFolder',json:'data.json',text:'readme.md'}
function initial(path) {
    switch(ext(path)){
        case 'tnm':
            if(!/^[A-Za-z_]\w*$/.test(stem(path))||!path.endsWith('.tnm'))throw Error('场景名需为字母或下划线开头的标识符，扩展名使用 .tnm')
            return scene.replace('level Stage','level '+stem(path))
        case 'bid':return 'var update(dt) => {\n    return dt;\n}\n'
        case 'json':return '{}\n'
        default:return ''
    }
}
async function newFile(kind='script',folder='') {
    const value=join(folder,defaults[kind])
    const path=await ask('新建'+({script:' Bid 脚本',scene:'场景',dir:'文件夹',json:'数据',text:'文件'})[kind],
        value,'相对于当前工程，目录需已存在。','创建',[folder?folder.length+1:0,value.lastIndexOf('.')>0?value.lastIndexOf('.'):value.length])
    if(!path)return
    if(kind==='scene'&&!path.endsWith('.tnm'))throw Error('场景文件需保留 .tnm 扩展名')
    if(kind==='script'&&!path.endsWith('.bid'))throw Error('脚本需保留 .bid 扩展名')
    await api('create',{path,text:kind==='dir'?'':initial(path),folder:kind==='dir'})
    await act.refresh()
    if(kind==='dir')act.folder(path)
    else await act.open(path)
}
function newMenu(anchor,folder='') {
    menu(anchor,[['Braces','Bid 脚本',()=>newFile('script',folder)],['Box','游戏场景',()=>newFile('scene',folder)],
        ['SwatchBook','材质文件',()=>act.createMaterial(folder)],
        ['Aperture','画质设置',act.openGraphics],
        ['LayoutTemplate','游戏界面',act.openHUD],['Gamepad2','操作设置',act.openControls],
        ['Film','过场时间轴',()=>createFilm(folder)],
        ['Mic','录制音频',()=>recordAudio(folder)],
        ['Activity','动画图',()=>createMotion(null,folder)],
        ['FileJson','JSON 数据',()=>newFile('json',folder)],['FilePlus','其他文本',()=>newFile('text',folder)],
        ['FolderPlus','文件夹',()=>newFile('dir',folder)],null,['Import','导入文件…',()=>choose(folder)],
        ['FolderPlus','导入文件夹…',()=>act.chooseFolder(folder)]])
}
async function rename(f,destination,copy=false) {
    const source=f.path,folder=f.kind==='dir'
    if(modified().length&&(!await confirm('需要先保存','移动或复制前需保存当前草稿。','全部保存')||!await act.save(true)))return
    const end=source.length-(folder?0:ext(source).length+1)
    if(!destination)destination=await ask(copy?'创建副本':'移动或重命名',source.slice(0,end)+(copy?'_copy':'')+source.slice(end),
        '修改文件夹路径可移动文件。','继续',[source.length-base(source).length,end])
    if(!destination||source===destination)return
    f=file(source)??f
    if(!copy&&demo){
        if(!await act.relocate(source,destination))return
    }else if(!copy&&/^(assets|sources)\//.test(source)){
        const params={source,destination,literals:true}
        const result=await request('/move',{...params,preview:true})
        const paths=result.files||result.changed||result.updated||[]
        const message=source+'\n→ '+destination+'\n\n'+result.references+' 个文件引用这项资源。'+
            (Array.isArray(paths)&&paths.length?'\n\n'+paths.join('\n'):'')+
            (result.scripts.length?'\n将更新脚本中的资源路径\n'+result.scripts.join('\n'):'')
        if(!await confirm('预览引用更新',message,'移动并更新'))return
        await request('/move',{...params,revision:result.revision,preview:false})
    }else if(!copy&&f.kind==='script'){
        const params={path:source,destination,stamp:file(source).stamp}
        const {revision,sites,files}=await api('rename',{...params,preview:true})
        const lines=sites.slice(0,40).map(s=>s.path+' · 第 '+s.line+' 行')
        const message=source+'\n→ '+destination+'\n\n将更新 '+files+' 个文件中的 '+sites.length+' 处模块导入。\n'+lines.join('\n')
        if(!await confirm('移动 Bid 模块',message+(sites.length>40?'\n…':''),'移动并更新'))return
        if(modified().length)throw Error('草稿已更改，请先保存再继续')
        await api('rename',{...params,revision})
    }else{
        await api(copy?'duplicate':'rename',{path:source,stamp:f.stamp,destination,folder})
    }
    if(!copy)await act.moveTabs(source,destination)
    else await act.refresh()
    if(!folder)await act.open(destination)
    act.reveal(destination)
}
async function remove(f) {
    const affected=()=>S.tabs.filter(t=>within(t.path,f.path))
    function check(){
        if(affected().some(dirty))throw Error('请先保存或关闭该路径下的草稿')
    }
    check()
    await scanLevels()
    const graph=await act.scanGraph()
    const refs=referencesTo(graph||S.graph,f.path)
    const risks=refs.length?'\n\n以下 '+refs.length+' 个文件的引用可能失效\n'+refs.slice(0,12).join('\n')+
        (refs.length>12?'\n…':''):''
    const warning=graph?'动态引用可能未收录。':'依赖索引未能刷新，可能遗漏引用。'
    const args={path:f.path,stamp:f.stamp,folder:f.kind==='dir'}
    let summary=''
    if(args.folder){
        const report=await api('trash',{...args,preview:true})
        args.revision=report.revision
        summary='\n共 '+report.files+' 个文件，'+(report.count-report.files)+' 个子目录，'+bytes(report.size)
    }
    const title=f.path+summary+risks+'\n\n'+warning+'可从底部的历史面板恢复。'
    if(!await confirm('移到回收站',title,'移动',true))return
    check()
    await api('trash',args)
    for(const t of affected())if(!dirty(t))await act.close(t,true)
    await act.refresh();toast('已移到回收站')
}
export async function copyText(text) {
    try{await navigator.clipboard.writeText(text);toast('已复制 · '+text)}
    catch {await ask('复制路径',text,'按 Ctrl C 复制','完成')}
}
function actions(f,anchor){
    const folder=f.kind==='dir',local=!f.path.startsWith('$sdk/'),target=folder?f.path:dir(f.path)
    const locked=demo&&f.original||['bid.mod','main.bid','assets','prefabs','sources'].includes(f.path)
    menu(anchor,[['FolderOpen','打开',()=>folder?act.folder(f.path):act.open(f.path)],
        S.scene&&f.path.endsWith('.material.json')&&['Link','绑定选中物体',()=>act.useMaterial(f.path)],
        S.scene&&act.model(f)&&['Box','添加到当前场景',()=>act.addModel(f.path)],
        f.editable&&['CodeXml','以源码打开',()=>act.open(f.path,'source')],
        folder&&local&&['FilePlus','新建脚本',()=>newFile('script',target)],
        folder&&local&&['FolderPlus','新建文件夹',()=>newFile('dir',target)],
        folder&&local&&['Import','导入文件…',()=>choose(target)],
        folder&&local&&['FolderPlus','导入文件夹…',()=>act.chooseFolder(target)],null,
        ['Clipboard','复制路径',()=>copyText(f.path)],
        local&&['Network','资源依赖图',()=>act.openLinks(f.path)],
        !folder&&['GitFork','查看引用',()=>act.references(f.path)],
        !folder&&['Download','下载文件',()=>download(url('download',f.path),base(f.path))],
        local&&null,local&&!folder&&['CopyPlus','创建副本',()=>rename(f,null,true)],
        local&&!locked&&['Pencil','移动或重命名',()=>rename(f),'F2'],
        local&&!locked&&['Trash2','移到回收站',()=>remove(f),'Del','danger']])
}
let uploadTo=''
function choose(folder) {uploadTo=folder;$('import-files').click()}
async function upload(files,folder){
    if(!files.length)return
    let count=0
    for(const f of files){
        const path=join(folder,f.name)
        try{await api(query('upload',path),f);count++}
        catch(e){log(path+' · '+e.message,'error')}
    }
    await act.refresh()
    if(count!==files.length)act.dock('console')
    toast('已导入 '+count+' / '+files.length+' 个文件')
}
export function draggable(el,f) {
    if(f.path.startsWith('$sdk/'))return
    el.draggable=true
    el.ondragstart=e=>{e.dataTransfer.setData('application/x-tenon-path',f.path);e.dataTransfer.effectAllowed='copyMove'}
}
export function drop(el,folder) {
    el.ondragover=e=>{e.preventDefault();e.stopPropagation();el.classList.add('over')}
    el.ondragleave=()=>el.classList.remove('over')
    el.ondrop=e=>{
        e.preventDefault();e.stopPropagation();el.classList.remove('over')
        const target=typeof folder==='function'?folder():folder
        const source=e.dataTransfer.getData('application/x-tenon-path')
        if(source&&file(source))guard(rename)(file(source),join(target,base(source)))
        else dropped(e.dataTransfer,target).catch(e=>{log(e.message,'error');toast(e.message,'error')})
    }
}
export function operations(){
    folders()
    Object.assign(act,{newFile,newMenu,rename,remove,fileMenu:actions,copyText,choose,upload})
    $('import-files').onchange=guard(async e=>{
        const files=[...e.target.files]
        e.target.value=''
        await upload(files,uploadTo)
    })
}
