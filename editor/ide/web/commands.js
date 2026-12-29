import {togglePair,paired} from './panes.js'
import {createFilm} from './timeline-files.js'
import {$,act,state as S,on,emit,guard,fail,toast,btn,icon,el,base,dir,file,label,ext,span,demo,tabFor,modified,blob,dirty,
    setting,log,download,url,fileIcon,phone,textOf,join} from './core.js'
import {menu,ask,confirm,panel,chooser} from './dialogs.js'
import {codeView,format,undo,refreshSettings} from './editor.js'
import {groupSelection,ungroup} from './batch.js'
import {many,clearPick} from './selection.js'
import {symbolAction} from './refactor.js'
import {definition} from './assistance.js'
import {createMotion} from './motion-data.js'
import {scripts,index} from './symbols.js'
import {toggleComment,openSearchPanel,foldAll,unfoldAll} from './vendor.js'
import {removeEntity,copyEntity} from './entities.js'
import {preferences,projectMenu,exportMenu,products,localNotice} from './preferences.js'

export function palette(mode='files') {
    if(mode==='symbols'&&S.tab?.kind!=='script')mode='all-symbols'
    const commands=mode==='commands',symbols=mode.endsWith('symbols')
    const title=commands?'命令面板':symbols?'转到符号':'快速打开'
    const choices=commands?entries().map(([key,glyph,label,run])=>({label,key,icon:glyph,run})):
        symbols?(mode==='symbols'?[S.tab.path]:scripts()).flatMap(path=>index(path).symbols.map(s=>({
            label:s.signature,detail:path+' · '+s.line,icon:s.type==='function'?'SquareFunction':'Variable',
            run:()=>act.goto(path,s.line,s.column)}))):
        [...S.files.values(),...Object.keys(S.sdk).map(file)].filter(f=>f?.kind!=='dir').map(f=>({
            label:base(f.path),detail:dir(label(f.path)),path:f.path,run:()=>act.open(f.path)}))
    chooser(title,q=>{
        const terms=q.toLowerCase().split(/\s+/)
        const items=choices.filter(item=>terms.every(k=>(item.label+' '+(item.detail||'')).toLowerCase().includes(k)))
        if(q)items.sort((a,b)=>+b.label.toLowerCase().startsWith(terms[0])-a.label.toLowerCase().startsWith(terms[0]))
        return items.slice(0,150).map(item=>item.path?{...item,node:fileIcon(file(item.path))}:item)
    },commands?'输入命令…':symbols?'输入符号名称…':'输入文件名或路径…')
}
async function goLine(){
    if(!codeView())return
    const value=await ask('转到行','1','行号或行号,列号','转到')
    if(value){const [line,column]=value.split(/[,:，：]/).map(Number);await act.goto(S.tab.path,line,column)}
}
function globalFind(replacing=false) {
    const v=codeView(),s=v?.state.selection.main
    const value=s&&!s.empty?v.state.sliceDoc(s.from,s.to).split('\n')[0]:undefined
    act.search(value,false,replacing)
}
function entries(){
    return [
        ...(demo?[['','Folders','浏览器项目库 · 新建与导入',()=>act.library()]]:[]),
        ['Ctrl F5','Aperture','单独试玩当前关卡',()=>act.playLevel()],
        ['Ctrl \\','Columns2',paired()?'合并编辑栏':'并排编辑文件',togglePair],
        ['Alt F12','SplitSquareHorizontal','在旁边打开定义',()=>definition(undefined,true)||toast('未找到定义')],
        ['Ctrl P','FileSearch','快速打开文件',()=>palette()],['Ctrl Shift P','Command','命令面板',()=>palette('commands')],
        ['Ctrl N','FilePlus','新建 Bid 脚本',()=>act.newFile('script','')],['','Box','新建场景',()=>act.newFile('scene',file('assets')?'assets':'')],
        ['','Network','资源依赖图 · 查找引用与缺失文件',()=>act.openLinks()],
        ['','SwatchBook','新建材质文件',()=>act.createMaterial()],
        ['','SwatchBook','材质编辑器 · 共享、绑定与局部副本',act.openSurfaces],
        ['','Aperture','画质设置 · 光追、抗锯齿、DLSS 与滤镜',act.openGraphics],
        ['','LayoutTemplate','游戏界面 · 控件、文字与按钮',act.openHUD],
        ['','Gamepad2','操作设置 · 键鼠、手柄、触屏与提示',act.openControls],
        ['','Film','新建过场时间轴',()=>createFilm()],
        ['','Route','从场景生成导航网格',()=>act.bakeNavigation()],
        ['','Activity','新建动画图',()=>createMotion(act.model(S.tab)?S.tab:null,file('assets')?'assets':'')],
        ['Ctrl S','Save','保存当前文档',()=>act.save()],['Ctrl Shift S','SaveAll','全部保存',()=>act.save(true)],
        ['Ctrl Shift E','Files','工程文件',()=>act.side('files')],['Ctrl Shift F','Search','全局搜索',()=>globalFind()],
        ['Ctrl Shift H','ReplaceAll','批量替换',()=>globalFind(true)],['Ctrl Shift O','ListTree','当前文件符号',()=>palette('symbols')],
        ['Alt ArrowLeft','ArrowLeft','后退到上一个位置',act.back],['Alt ArrowRight','ArrowRight','前进到下一个位置',act.forward],
        ['Ctrl T','Variable','工程符号',()=>palette('all-symbols')],['Ctrl G','Hash','转到行',goLine],
        ['Ctrl F','Search','文档查找与替换',()=>codeView()&&openSearchPanel(codeView())],
        ['Ctrl /','Code','切换注释',()=>codeView()&&toggleComment(codeView())],
        ['Ctrl Space','Braces','代码补全',()=>act.complete()],['F12','ArrowRight','转到定义',()=>definition()||toast('未找到定义')],
        ['F2','Pencil','重命名 Bid 符号',()=>symbolAction(true)],
        ['Shift F12','TextSearch','查找引用',()=>symbolAction()],['Alt Shift F','AlignLeft','整理缩进或格式化 JSON',format],
        ['','BookOpen','Bid 标准库速查',()=>act.open('$sdk/guides/bid-api.md')],
        ['','ChevronsDownUp','折叠所有代码',()=>codeView()&&foldAll(codeView())],
        ['','List','展开所有代码',()=>codeView()&&unfoldAll(codeView())],
        ['Ctrl Shift M','CircleAlert','问题面板',()=>act.dock('problems')],['Ctrl Enter','CheckCheck','检查 Bid',()=>act.diagnose(true)],
        ['F5','Play','运行游戏',()=>act.run()],['Shift F5','Square','停止运行',()=>act.stop()],
        ['F9','CircleDot','切换源码断点或检查点',()=>act.pointAtCursor()],['Shift F9','Eye','观察当前检查点',()=>act.pointAtCursor(true)],
        ...(demo?[]:[['F10','StepForward','单步执行 Bid 语句',()=>act.resume(true)],['Alt F9','Settings2','断点变量与命中次数',()=>act.pointAtCursor(false,true)]]),
        ['F6','Pause','暂停或继续游戏',()=>act.send('freeze')],['F7','StepForward','前进一步',()=>act.send('frame')],
        ['Ctrl B','PanelLeft','切换侧栏',()=>act.toggle('left')],['Ctrl J','PanelBottom','切换底部面板',()=>act.toggle('dock')],
        ['Ctrl Alt I','PanelRight','切换检查器',()=>act.toggle('right')],
        ['Ctrl ,','Settings','偏好设置',preferences],['','Package','构建与导出',exportMenu],
        ['','RefreshCw','刷新工程',()=>act.refresh(true)],['','History','版本记录与回收站',()=>act.dock('history')],
        ['F1','Keyboard','快捷键',help]
    ]
}
function help(){
    const box=el('div','scroller')
    for(const [key,,label,run] of [...entries(),['Q / W / E / R / O',null,'选择 / 移动 / 旋转 / 缩放 / 环绕'],['Alt + 拖动',null,'环绕相机'],
        ['Shift + 拖动',null,'平移和缩放吸附 0.1，旋转吸附 15°'],['Ctrl / Shift 单击',null,'多选实体 / 选择连续层级'],
        ['Ctrl G / Ctrl Shift G',null,'成组 / 解组'],['Ctrl D / Delete',null,'复制 / 删除选中分支'],
        ['F',null,'定位选中对象'],['Shift Space',null,'专注模式']]){
        if(!key)continue
        const row=btn(null,label,run?()=>{$('modal').close('');return run()}:null,label,'row')
        row.append(el('kbd','',key));box.append(row)
    }
    panel('快捷键',box,[],'shortcuts')
}
function tabMenu(t,anchor) {
    if(!t)return act.newMenu(anchor)
    menu(anchor,[['X','关闭',()=>act.close(t)],['Files','关闭其他标签',async()=>{
        for(const other of [...S.tabs])if(other!==t&&!await act.close(other))break
    }],['FilePlus','新建脚本',()=>act.newFile('script','')],null,
    t.editable&&['Save','保存',()=>act.save(false,t)],t.editable&&['RefreshCw','检查磁盘版本',()=>act.checkDisk(t,true)],
    t.kind==='script'&&['TextSearch','查找引用',()=>{act.activate(t);return symbolAction()},'Shift F12'],
    t.kind==='script'&&t.editable&&['Pencil','重命名 Bid 符号',()=>{act.activate(t);return symbolAction(true)},'F2'],
    t.cm&&!S.playing&&['Columns2',t===S.tab?'选择并排文件':'在旁边打开',()=>act.pairWith(t)],
    t.cm&&['Download','下载当前文本',()=>blob(textOf(t),base(t.path))],
    t.kind!=='player'&&['Clipboard','复制路径',()=>act.copyText(t.path)],
    t.kind!=='player'&&['FolderOpen','在文件树定位',()=>act.reveal(t.path)],
    t.editable&&['History','查看历史版本',()=>{act.activate(t);act.dock('history')}],
    t.kind==='scene'&&!demo&&['ExternalLink','独立场景编辑器',()=>act.standalone(t.path)]])
}
function keydown(e){
    if(e.isComposing||$('modal').open||!$('popup').hidden)return
    const key=e.key.length===1?e.key.toUpperCase():e.key
    const inControl=e.target.closest('input,select,textarea,[contenteditable]')
    const mod=e.ctrlKey||e.metaKey
    const shortcut=(mod?'Ctrl ':'')+(e.altKey?'Alt ':'')+(e.shiftKey?'Shift ':'')+(key===' '?'Space':key)
    if(['Alt ArrowLeft','Alt ArrowRight'].includes(shortcut)&&e.target.closest('textarea,input,select'))return
    const tree=e.target.closest('#side-tree')
    const scene=S.tab?.kind==='scene'&&S.tab.mode!=='source'&&!inControl&&(!tree||S.layout.side==='hierarchy')
    if(S.tab?.hud&&!S.asset&&!inControl&&!$('viewer').hidden&&
        (e.target===document.body||e.target.closest('.hud-editor,.hud-field'))){
        try{
            if(S.tab.hud.keyboard(shortcut)){e.preventDefault();e.stopPropagation();return}
        }catch(error){e.preventDefault();fail(error);return}
    }
    if(scene&&tree&&shortcut==='Ctrl Space')return
    if(codeView()?.hasFocus&&['Ctrl /','Ctrl F','Ctrl Space','F12','Shift F12','Alt Shift F'].includes(shortcut))return
    if(shortcut==='F2'&&!scene&&(S.tab?.kind!=='script'||inControl&&!codeView()?.hasFocus))return
    let fn=entries().find(([k])=>k===shortcut)?.[3]
    if(!inControl&&['Ctrl Z','Ctrl Shift Z','Ctrl Y'].includes(shortcut))fn=()=>undo(shortcut!=='Ctrl Z')
    if(!inControl&&!phone()&&shortcut==='Shift Space')fn=()=>$('maximize').click()
    if(key==='Escape'&&act.cancelMarquee?.()){e.preventDefault();return}
    if(key==='Escape'&&!inControl)fn=()=>{if(scene)clearPick();act.hideDrawers();document.body.classList.remove('zen');act.updateLayout()}
    if(scene) {
        const command={Q:'pointer',W:'move',E:'rotate',R:'scale',O:'orbit',F:'focus'}[shortcut]
        if(command)fn=()=>$(command).click()
        if(S.selected&&S.selected!=='Game'){
            if(shortcut==='Ctrl G')fn=groupSelection
            if(shortcut==='Ctrl Shift G')fn=()=>ungroup()
            if(shortcut==='F2'&&!many())fn=()=>act.renameEntity(tree?e.target.closest('.tree-row')?.dataset.id||S.selected:S.selected)
            if(shortcut==='Ctrl D')fn=()=>copyEntity(S.selected)
            if(shortcut==='Delete')fn=()=>removeEntity(S.selected)
        }
    }
    if(!fn)return
    e.preventDefault();e.stopPropagation()
    if(!e.repeat)guard(fn)()
}
export function commands(){
    Object.assign(act,{symbolAction,palette,tabMenu,format,products,localNotice})
    $('palette').onclick=()=>palette()
    $('project').onclick=projectMenu;$('settings').onclick=preferences
    $('export').onclick=exportMenu;$('cursor').onclick=guard(goLine)
    $('language').onclick=preferences
    $('shortcuts').onclick=help
    document.addEventListener('keydown',keydown,true)
}
