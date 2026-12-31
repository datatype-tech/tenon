import {deviceReports} from './device-reports.js'
import {frameImport} from './frame-import.js'
import {togglePair,paired} from './panes.js'
import {drafts} from './recovery.js'
import {createFilm} from './timeline-files.js'
import {tr,$,act,state as S,on,emit,guard,fail,toast,btn,icon,el,base,dir,file,label,ext,span,demo,tabFor,modified,blob,dirty,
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
    const title=commands?tr('命令面板','Command palette'):symbols?tr('转到符号','Go to symbol'):tr('快速打开','Quick Open')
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
    },commands?tr('输入命令…','Type a command…'):symbols?tr('输入符号名称…','Type a symbol…'):tr('输入文件名或路径…','Type a file name or path…'))
}
async function goLine(){
    if(!codeView())return
    const value=await ask(tr('转到行','Go to line'),'1',tr('行号或行号,列号','Line or line,column'),tr('转到','Go'))
    if(value){const [line,column]=value.split(/[,:，：]/).map(Number);await act.goto(S.tab.path,line,column)}
}
function globalFind(replacing=false) {
    const v=codeView(),s=v?.state.selection.main
    const value=s&&!s.empty?v.state.sliceDoc(s.from,s.to).split('\n')[0]:undefined
    act.search(value,false,replacing)
}
function entries(){
    return [
        ...(demo?[['','Folders',tr('浏览器项目库 · 新建与导入','Project library · Create and import'),()=>act.library()]]:[]),
        ...(!demo?[['','Radio',tr('实时协作 · 当前文件','Live editing · Current file'),()=>act.coedit()],['','GitFork',tr('工程协作 · 审阅与合并',
            'Team review · Review and merge'),()=>import('./team-window.js').then(m=>m.teamWindow())]]:[]),
        ['Ctrl F5','Aperture',tr('单独试玩当前关卡','Play this level'),()=>act.playLevel()],
        ['','Compass',tr('第一人称试玩关卡','Play in first person'),()=>act.playLevel(true)],
        ['Ctrl \\','Columns2',paired()?tr('合并编辑栏','Merge editor panes'):tr('并排编辑文件','Open side by side'),togglePair],
        ['Alt F12','SplitSquareHorizontal',tr('在旁边打开定义','Open definition to the side'),()=>definition(undefined,true)||toast(tr('未找到定义','Definition not found'))],
        ['Ctrl P','FileSearch',tr('快速打开文件','Quick Open'),()=>palette()],['Ctrl Shift P','Command',tr('命令面板','Command palette'),()=>palette('commands')],
        ['Ctrl N','FilePlus',tr('新建 Bid 脚本','New Bid script'),()=>act.newFile('script','')],['','Box',tr('新建场景','New scene'),()=>act.newFile('scene',file('assets')?'assets':'')],
        ['','Network',tr('资源依赖图 · 查找引用与缺失文件','Asset dependencies · Find references and missing files'),()=>act.openLinks()],
        ['','Boxes',tr('新建物理资产','New physics asset'),()=>act.createPhysics()],
        ['','Sparkles',tr('新建粒子系统','New particle system'),()=>act.createEffect()],
        ['','SwatchBook',tr('新建材质文件','New material file'),()=>act.createMaterial()],
        ['','SwatchBook',tr('材质编辑器 · 共享、绑定与局部副本','Material editor · Share, bind and make local copies'),act.openSurfaces],
        ['','Zap',tr('技能系统 · 属性、效果与冷却','Abilities · Attributes, effects and cooldowns'),act.openAbilities],
        ['','ListTree',tr('行为树 · AI 决策、黑板与任务','Behavior tree · AI, blackboards and tasks'),act.openBehavior],
        ['','GitFork',tr('游戏逻辑 · 事件、变量与实体控制','Game logic · Events, variables and entities'),act.openLogic],
        ['','Cpu',tr('游戏库设备报告 · 对照 DLSS 检查','Game library reports · Compare DLSS checks'),deviceReports],
        ['','Film',tr('打开帧序列 · 插帧与像素对比','Open frame archive · Generated frames and pixel comparison'),frameImport],
        ['','Aperture',tr('画质设置 · 光追、抗锯齿、DLSS 与滤镜','Graphics · Ray tracing, anti-aliasing, DLSS and filters'),act.openGraphics],
        ['','LayoutTemplate',tr('游戏界面 · 控件、文字与按钮','Game UI · Widgets, text and buttons'),act.openHUD],
        ['','Gamepad2',tr('操作设置 · 键鼠、手柄、触屏与提示','Controls · Keyboard, mouse, controller and touch'),act.openControls],
        ['','Film',tr('新建过场时间轴','New cinematic timeline'),()=>createFilm()],
        ['','Route',tr('从场景生成导航网格','Build navigation mesh from scene'),()=>act.bakeNavigation()],
        ...(demo?[]:[['','Layers',tr('生成世界分区与远景模型','Build world partitions and HLODs'),()=>act.makeGrid()]]),
        ['','Activity',tr('新建动画图','New animation graph'),()=>createMotion(act.model(S.tab)?S.tab:null,file('assets')?'assets':'')],
        ['Ctrl S','Save',tr('保存当前文档','Save current document'),()=>act.save()],['Ctrl Shift S','SaveAll',tr('全部保存','Save all'),()=>act.save(true)],
        ['Ctrl Shift E','Files',tr('工程文件','Project files'),()=>act.side('files')],['Ctrl Shift F','Search',tr('全局搜索','Search in project'),()=>globalFind()],
        ['Ctrl Shift H','ReplaceAll',tr('批量替换','Replace in files'),()=>globalFind(true)],['Ctrl Shift O','ListTree',tr('当前文件符号','Document symbols'),()=>palette('symbols')],
        ['Alt ArrowLeft','ArrowLeft',tr('后退到上一个位置','Go back'),act.back],['Alt ArrowRight','ArrowRight',tr('前进到下一个位置','Go forward'),act.forward],
        ['Ctrl T','Variable',tr('工程符号','Project symbols'),()=>palette('all-symbols')],['Ctrl G','Hash',tr('转到行','Go to line'),goLine],
        ['Ctrl F','Search',tr('文档查找与替换','Find and replace in document'),()=>codeView()&&openSearchPanel(codeView())],
        ['Ctrl /','Code',tr('切换注释','Toggle comment'),()=>codeView()&&toggleComment(codeView())],
        ['Ctrl Space','Braces',tr('代码补全','Code completion'),()=>act.complete()],['F12','ArrowRight',tr('转到定义','Go to definition'),()=>definition()||toast(tr('未找到定义','Definition not found'))],
        ['F2','Pencil',tr('重命名 Bid 符号','Rename Bid symbol'),()=>symbolAction(true)],
        ['Shift F12','TextSearch',tr('查找引用','Find references'),()=>symbolAction()],['Alt Shift F','AlignLeft',tr('整理缩进或格式化 JSON','Indent code or format JSON'),format],
        ['','BookOpen',tr('Bid 标准库速查','Bid standard library'),()=>act.open('$sdk/guides/bid-api.md')],
        ['','ChevronsDownUp',tr('折叠所有代码','Fold all'),()=>codeView()&&foldAll(codeView())],
        ['','List',tr('展开所有代码','Unfold all'),()=>codeView()&&unfoldAll(codeView())],
        ['Ctrl Shift M','CircleAlert',tr('问题面板','Problems'),()=>act.dock('problems')],['Ctrl Enter','CheckCheck',tr('检查 Bid','Check Bid'),()=>act.diagnose(true)],
        ['F5','Play',tr('运行游戏','Play game'),()=>act.restart()],['Shift F5','Square',tr('停止运行','Stop game'),()=>act.stop()],
        ['F9','CircleDot',tr('切换源码断点或检查点','Toggle breakpoint or checkpoint'),()=>act.pointAtCursor()],['Shift F9','Eye',tr('观察当前检查点','Watch current checkpoint'),()=>act.pointAtCursor(true)],
        ...(demo?[]:[['F10','StepForward',tr('单步执行 Bid 语句','Step into Bid statement'),()=>act.resume(true)],
            ['Ctrl F8','CircleDot',tr('运行到当前语句','Run to cursor'),()=>act.runToCursor()],
            ['Ctrl F10','ArrowRight',tr('步过函数调用','Step over call'),()=>act.resume('over')],
            ['Shift F10','ArrowLeft',tr('跳出当前调用','Step out'),()=>act.resume('out')],
            ['Alt F9','Settings2',tr('断点变量与命中次数','Breakpoint variables and hit counts'),()=>act.pointAtCursor(false,true)]]),
        ['F6','Pause',tr('暂停或继续游戏','Pause or resume'),()=>act.send('freeze')],['F7','StepForward',tr('前进一步','Step forward'),()=>act.send('frame')],
        ['Ctrl B','PanelLeft',tr('切换侧栏','Toggle sidebar'),()=>act.toggle('left')],['Ctrl J','PanelBottom',tr('切换底部面板','Toggle bottom panel'),()=>act.toggle('dock')],
        ['Ctrl Alt I','PanelRight',tr('切换检查器','Toggle inspector'),()=>act.toggle('right')],
        ['Ctrl ,','Settings',tr('偏好设置','Preferences'),preferences],['','Package',tr('构建与导出','Build and export'),exportMenu],
        ['','History',tr('查看与恢复本机草稿','View and recover local drafts'),drafts],
        ['','RefreshCw',tr('刷新工程','Refresh project'),()=>act.refresh(true)],['','History',tr('版本记录与回收站','History and trash'),()=>act.dock('history')],
        ['F1','Keyboard',tr('快捷键','Keyboard shortcuts'),help]
    ]
}
function help(){
    const box=el('div','scroller')
    for(const [key,,label,run] of [...entries(),['Q / W / E / R / O',null,tr('选择 / 移动 / 旋转 / 缩放 / 环绕','Select / Move / Rotate / Scale / Orbit')],[tr('Alt + 拖动','Alt + drag'),null,tr('环绕相机','Orbit camera')],
        [tr('Shift + 拖动','Shift + drag'),null,tr('平移和缩放吸附 0.1，旋转吸附 15°','Snap move and scale to 0.1, rotation to 15°')],
            [tr('Ctrl / Shift 单击','Ctrl / Shift click'),null,tr('多选实体 / 选择连续层级','Toggle selection / Select range')],
        ['Ctrl G / Ctrl Shift G',null,tr('成组 / 解组','Group / Ungroup')],['Ctrl D / Delete',null,tr('复制 / 删除选中分支','Duplicate / Delete selected branch')],
        ['F',null,tr('定位选中对象','Frame selection')],['Shift Space',null,tr('专注模式','Focus mode')]]){
        if(!key)continue
        const row=btn(null,label,run?()=>{$('modal').close('');return run()}:null,label,'row')
        row.append(el('kbd','',key));box.append(row)
    }
    panel(tr('快捷键','Keyboard shortcuts'),box,[],'shortcuts')
}
function tabMenu(t,anchor) {
    if(!t)return act.newMenu(anchor)
    menu(anchor,[['X',tr('关闭','Close'),()=>act.close(t)],['Files',tr('关闭其他标签','Close other tabs'),async()=>{
        for(const other of [...S.tabs])if(other!==t&&!await act.close(other))break
    }],['FilePlus',tr('新建脚本','New script'),()=>act.newFile('script','')],null,
    t.editable&&['Save',tr('保存','Save'),()=>act.save(false,t)],t.editable&&['RefreshCw',tr('检查磁盘版本','Check disk version'),()=>act.checkDisk(t,true)],
    t.kind==='script'&&['TextSearch',tr('查找引用','Find references'),()=>{act.activate(t);return symbolAction()},'Shift F12'],
    t.kind==='script'&&t.editable&&['Pencil',tr('重命名 Bid 符号','Rename Bid symbol'),()=>{act.activate(t);return symbolAction(true)},'F2'],
    t.cm&&!S.playing&&['Columns2',t===S.tab?tr('选择并排文件','Select file to open beside'):tr('在旁边打开','Open to the side'),()=>act.pairWith(t)],
    t.cm&&['Download',tr('下载当前文本','Download current text'),()=>blob(textOf(t),base(t.path))],
    t.kind!=='player'&&['Clipboard',tr('复制路径','Copy path'),()=>act.copyText(t.path)],
    t.kind!=='player'&&['FolderOpen',tr('在文件树定位','Reveal in file tree'),()=>act.reveal(t.path)],
    t.editable&&['History',tr('查看历史版本','View history'),()=>{act.activate(t);act.dock('history')}],
    t.kind==='scene'&&!demo&&['ExternalLink',tr('独立场景编辑器','Standalone scene editor'),()=>act.standalone(t.path)]])
}
function keydown(e){
    if(e.isComposing||document.querySelector('dialog[open]')||!$('popup').hidden)return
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
