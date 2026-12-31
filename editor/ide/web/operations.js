import {bakeLabel,bakeMesh} from './tvg-bake.js'
import {openRig} from './rig-data.js'
import {referencesTo} from './link-sources.js'
import {scanLevels} from './levels.js'
import {createFilm} from './timeline-files.js'
import {tr,$,state as S,act,api,query,request,toast,log,bytes,el,span,icon,demo,guard,base,ext,dir,stem,file,within,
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
            if(!/^[A-Za-z_]\w*$/.test(stem(path))||!path.endsWith('.tnm'))throw Error(tr('场景名需为字母或下划线开头的标识符，扩展名使用 .tnm','Start the scene name with a letter or underscore and use the .tnm extension.'))
            return scene.replace('level Stage','level '+stem(path))
        case 'bid':return 'var update(dt) => {\n    return dt;\n}\n'
        case 'tnfx':return JSON.stringify({version:1,emitters:[]},null,2)+'\n'
        case 'json':return '{}\n'
        default:return ''
    }
}
async function newFile(kind='script',folder='') {
    const value=join(folder,defaults[kind])
    const path=await ask(tr('新建','New ')+({script:tr(' Bid 脚本','Bid script'),scene:tr('场景','Scene'),dir:tr('文件夹','Folder'),json:tr('数据','Data'),text:tr('文件','File')})[kind],
        value,tr('相对于当前工程，目录需已存在。','Use a project-relative path in an existing folder.'),tr('创建','Create'),[folder?folder.length+1:0,value.lastIndexOf('.')>0?value.lastIndexOf('.'):value.length])
    if(!path)return
    if(kind==='scene'&&!path.endsWith('.tnm'))throw Error(tr('场景文件需保留 .tnm 扩展名','Keep the .tnm extension for scene files.'))
    if(kind==='script'&&!path.endsWith('.bid'))throw Error(tr('脚本需保留 .bid 扩展名','Keep the .bid extension for scripts.'))
    await api('create',{path,text:kind==='dir'?'':initial(path),folder:kind==='dir'})
    await act.refresh()
    if(kind==='dir')act.folder(path)
    else await act.open(path)
}
function newMenu(anchor,folder='') {
    menu(anchor,[['Braces',tr('Bid 脚本','Bid script'),()=>newFile('script',folder)],['Box',tr('游戏场景','Game scene'),()=>newFile('scene',folder)],
        ['Map',tr('地形','Terrain'),()=>act.createLandscape(folder)],
        ['Boxes',tr('物理资产','Physics asset'),()=>act.createPhysics(folder)],
        ['Sparkles',tr('粒子系统','Particle system'),()=>act.createEffect(folder)],
        ['SwatchBook',tr('材质文件','Material file'),()=>act.createMaterial(folder)],
        ['GitFork',tr('游戏逻辑','Game logic'),act.openLogic],
        ['ListTree',tr('行为树','Behavior tree'),act.openBehavior],
        ['Zap',tr('技能系统','Abilities'),act.openAbilities],
        ['Aperture',tr('画质设置','Graphics'),act.openGraphics],
        ['LayoutTemplate',tr('游戏界面','Game UI'),act.openHUD],['Gamepad2',tr('操作设置','Controls'),act.openControls],
        ['Film',tr('过场时间轴','Cinematic timeline'),()=>createFilm(folder)],
        ['Mic',tr('录制音频','Record audio'),()=>recordAudio(folder)],
        ['Activity',tr('动画图','Animation graph'),()=>createMotion(null,folder)],
        ['FileJson',tr('JSON 数据','JSON data'),()=>newFile('json',folder)],['FilePlus',tr('其他文本','Other text'),()=>newFile('text',folder)],
        ['FolderPlus',tr('文件夹','Folder'),()=>newFile('dir',folder)],null,['Import',tr('导入文件…','Import files…'),()=>choose(folder)],
        ['FolderPlus',tr('导入文件夹…','Import folder…'),()=>act.chooseFolder(folder)]])
}
async function rename(f,destination,copy=false) {
    const source=f.path,folder=f.kind==='dir'
    if(modified().length&&(!await confirm(tr('需要先保存','Save first'),tr('移动或复制前需保存当前草稿。','Save the current draft before moving or copying.'),tr('全部保存','Save all'))||!await act.save(true)))return
    const end=source.length-(folder?0:ext(source).length+1)
    if(!destination)destination=await ask(copy?tr('创建副本','Duplicate'):tr('移动或重命名','Move or rename'),source.slice(0,end)+(copy?'_copy':'')+source.slice(end),
        tr('修改文件夹路径可移动文件。','Change the folder path to move the file.'),tr('继续','Continue'),[source.length-base(source).length,end])
    if(!destination||source===destination)return
    if(!copy&&S.tabs.some(t=>within(t.path,destination)&&!within(t.path,source)))
        throw Error(tr('请先处理已经打开的目标文件','Resolve the open destination file first'))
    f=file(source)??f
    if(!copy&&demo){
        if(!await act.relocate(source,destination))return
    }else if(!copy&&/^(assets|sources)\//.test(source)){
        const params={source,destination,literals:true}
        const result=await request('/move',{...params,preview:true})
        const paths=result.files||result.changed||result.updated||[]
        const message=source+'\n→ '+destination+'\n\n'+result.references+tr(' 个文件引用这项资源。',' files reference this asset.')+
            (Array.isArray(paths)&&paths.length?'\n\n'+paths.join('\n'):'')+
            (result.scripts.length?tr('\n将更新脚本中的资源路径\n','\nThe following script paths will be updated\n')+result.scripts.join('\n'):'')
        if(!await confirm(tr('预览引用更新','Preview reference updates'),message,tr('移动并更新','Move and update')))return
        await request('/move',{...params,revision:result.revision,preview:false})
    }else if(!copy&&f.kind==='script'){
        const params={path:source,destination,stamp:file(source).stamp}
        const {revision,sites,files}=await api('rename',{...params,preview:true})
        const lines=sites.slice(0,40).map(s=>s.path+tr(' · 第 ',' · Line ')+s.line+tr(' 行',' lines'))
        const message=source+'\n→ '+destination+tr('\n\n将更新 ','\n\nUpdate ')+files+tr(' 个文件中的 ',' files with ')+sites.length+tr(' 处模块导入。\n',' module imports.\n')+lines.join('\n')
        if(!await confirm(tr('移动 Bid 模块','Move Bid module'),message+(sites.length>40?'\n…':''),tr('移动并更新','Move and update')))return
        if(modified().length)throw Error(tr('草稿已更改，请先保存再继续','Draft changed. Save before continuing.'))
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
        if(affected().some(dirty))throw Error(tr('请先保存或关闭该路径下的草稿','Save or close drafts under this path first'))
    }
    check()
    await scanLevels()
    const graph=await act.scanGraph()
    const refs=referencesTo(graph||S.graph,f.path)
    const risks=refs.length?tr('\n\n以下 ','\n\nReferences in ')+refs.length+tr(' 个文件的引用可能失效\n',' files may break\n')+refs.slice(0,12).join('\n')+
        (refs.length>12?'\n…':''):''
    const warning=graph?tr('动态引用可能未收录。','Dynamic references may be missing.'):tr('依赖索引未能刷新，可能遗漏引用。','The dependency index did not refresh. Some references may be missing.')
    const args={path:f.path,stamp:f.stamp,folder:f.kind==='dir'}
    let summary=''
    if(args.folder){
        const report=await api('trash',{...args,preview:true})
        args.revision=report.revision
        summary=tr('\n共 ','\nTotal · ')+report.files+tr(' 个文件，',' files, ')+(report.count-report.files)+tr(' 个子目录，',' subfolders, ')+bytes(report.size)
    }
    const title=f.path+summary+risks+'\n\n'+warning+tr('可从底部的历史面板恢复。','You can restore this item from History.')
    if(!await confirm(tr('移到回收站','Move to trash'),title,tr('移动','Move'),true))return
    check()
    await api('trash',args)
    for(const t of affected())if(!dirty(t))await act.close(t,true)
    await act.refresh();toast(tr('已移到回收站','Moved to trash'))
}
export async function copyText(text) {
    try{await navigator.clipboard.writeText(text);toast(tr('已复制 · ','Copied · ')+text)}
    catch {await ask(tr('复制路径','Copy path'),text,tr('按 Ctrl C 复制','Press Ctrl C to copy'),tr('完成','Done'))}
}
function actions(f,anchor){
    const folder=f.kind==='dir',local=!f.path.startsWith('$sdk/'),target=folder?f.path:dir(f.path)
    const locked=demo&&f.original||['bid.mod','main.bid','assets','prefabs','sources'].includes(f.path)
    menu(anchor,[['FolderOpen',tr('打开','Open'),()=>folder?act.folder(f.path):act.open(f.path)],
        S.scene&&f.path.endsWith('.material.json')&&['Link',tr('绑定选中物体','Bind to selected object'),()=>act.useMaterial(f.path)],
        act.model(f)&&!folder&&['Layers',bakeLabel,()=>bakeMesh(f.path)],
        act.model(f)&&f.path.startsWith('assets/')&&['Route',tr('打开骨骼控制','Open rig'),()=>openRig(f.path)],
        S.scene&&f.path.endsWith('.terrain.json')&&['Map',tr('放置地形','Place terrain'),()=>act.addTerrain(f.path)],
        S.scene&&f.path.endsWith('.tnfx')&&['Sparkles',tr('放置特效','Place effect'),()=>act.addEffect(f.path)],
        S.scene&&(act.model(f)||act.paged(f))&&['Box',tr('添加到当前场景','Add to this scene'),()=>act.addModel(f.path)],
        f.editable&&['CodeXml',tr('以源码打开','Open as code'),()=>act.open(f.path,'source')],
        folder&&local&&['FilePlus',tr('新建脚本','New script'),()=>newFile('script',target)],
        folder&&local&&['FolderPlus',tr('新建文件夹','New folder'),()=>newFile('dir',target)],
        folder&&local&&['Import',tr('导入文件…','Import files…'),()=>choose(target)],
        folder&&local&&['FolderPlus',tr('导入文件夹…','Import folder…'),()=>act.chooseFolder(target)],null,
        ['Clipboard',tr('复制路径','Copy path'),()=>copyText(f.path)],
        local&&['Network',tr('资源依赖图','Asset dependencies'),()=>act.openLinks(f.path)],
        !folder&&['GitFork',tr('查看引用','View references'),()=>act.references(f.path)],
        !folder&&['Download',tr('下载文件','Download file'),()=>download(url('download',f.path),base(f.path))],
        local&&null,local&&!folder&&['CopyPlus',tr('创建副本','Duplicate'),()=>rename(f,null,true)],
        local&&!locked&&['Pencil',tr('移动或重命名','Move or rename'),()=>rename(f),'F2'],
        local&&!locked&&['Trash2',tr('移到回收站','Move to trash'),()=>remove(f),'Del','danger']])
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
    toast(tr('已导入 ','Imported ')+count+' / '+files.length+tr(' 个文件',' files'))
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
