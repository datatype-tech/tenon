import {$,state as S,act,el,btn,span,icon,input,bytes,setting,demo,log,toast,request,base,guard,modified,blob} from './core.js'
import {tr} from './project-language.js'
import {deviceReports} from './device-reports.js'
import {frameImport} from './frame-import.js'
import {changeLanguage,workspace} from './language-menu.js'
import {menu,panel} from './dialogs.js'
import {patchMenu,patchDetails} from './release-patch.js'
import {adapterExport,adapterDetails} from './adapter-export.js'
import {drafts} from './recovery.js'
import {refreshSettings} from './editor.js'

function launch(path) {window.open(path,'_blank','noopener')}
export function projectMenu(){
    menu($('project'),[S.project.title+(demo?tr(' · 浏览器项目',' · Browser project'):''),
        demo&&['Folders',tr('项目库 · 新建与导入','Projects · Create and import'),act.library],S.project.hub&&['Folders',tr('工作区项目','Workspace projects'),workspace],
        ['Languages',tr('English','简体中文'),()=>changeLanguage()],
        ['FilePlus',tr('新建脚本','New script'),()=>act.newFile('script',''),'Ctrl N'],
        ['Search',tr('快速打开','Quick Open'),()=>act.palette(),'Ctrl P'],['Command',tr('命令面板','Command palette'),()=>act.palette('commands'),'Ctrl Shift P'],
        ['SaveAll',tr('全部保存','Save all'),()=>act.save(true),'Ctrl Shift S'],['RefreshCw',tr('刷新工程','Refresh project'),()=>act.refresh(true)],null,
        ['Layers',tr('场景与关卡','Scenes and levels'),()=>act.side('hierarchy')],['FolderOpen',tr('资源管理器','Asset browser'),()=>act.dock('assets')],
        ['Network',tr('资源依赖图','Asset dependencies'),()=>act.openLinks()],
        !demo&&['Radio',tr('实时协作…','Live editing…'),()=>act.coedit()],
        !demo&&['GitFork',tr('工程协作…','Team review…'),()=>import('./team-window.js').then(m=>m.teamWindow())],
        ['SwatchBook',tr('材质编辑器','Material editor'),act.openSurfaces],
        ['Aperture',tr('画质设置','Graphics'),act.openGraphics],
        ['Cpu',tr('游戏库设备报告','Game library reports'),deviceReports],
        ['Film',tr('打开帧序列','Open frame archive'),frameImport],
        ['LayoutTemplate',tr('游戏界面','Game UI'),act.openHUD],['Gamepad2',tr('操作设置','Controls'),act.openControls],
        ['History',tr('本机草稿…','Local drafts…'),drafts],['History',tr('历史与回收站','History and trash'),()=>act.dock('history')],['Settings',tr('偏好设置','Preferences'),preferences,'Ctrl ,'],
        ['BookOpen',tr('使用指南','User guide'),()=>act.open('$sdk/guides/ide.md')],['Keyboard',tr('快捷键','Keyboard shortcuts'),()=>$('shortcuts').click(),'F1'],
        demo&&['Info',tr('关于浏览器演示','About the web editor'),localNotice],null,['Info',tr('开源许可','Open source licenses'),()=>launch('notices.txt')]].filter(i=>i!==''))
}
export async function preferences() {
    const body=el('div','stack scroller prefs')
    const fields={}
    function add(text,name,options){
        const row=el('label','row')
        const node=options?el('select'):input(text,'','checkbox')
        if(options){
            for(const choice of options)node.append(new Option(...(Array.isArray(choice)?choice:[choice,choice])))
            node.value=String(S.settings[name])
        }else node.checked=S.settings[name]
        node.dataset.pref=name
        fields[name]=node
        row.append(span(text),node);body.append(row)
    }
    add(tr('代码字号','Code font size'),'font',[12,13,14,15,16,17,18,20,22,24])
    add(tr('缩进空格','Spaces per indent'),'tabSize',[2,4,8])
    add(tr('自动换行','Word wrap'),'wrap')
    add(tr('Bid 函数参数提示','Bid parameter hints'),'signatures')
    add(tr('停止输入后自动保存','Autosave when idle'),'autosave')
    if(!demo)add(tr('实时 Bid 检查','Live Bid checks'),'check')
    else add(tr('视口渲染器','Viewport renderer'),'viewport',[[tr('优先 WebGPU','Prefer WebGPU'),'auto'],[tr('仅 WebGPU','WebGPU only'),'webgpu'],[tr('Wasm 光追','Wasm RT'),'wasm']])
    add(tr('光追视口宽度','Ray-traced viewport width'),'preview',[640,960,1280,1600,1920])
    add(tr('试玩渲染器','Game renderer'),'output',[[tr('自动选择光追后端','Automatic ray tracing'),'auto'],[tr('仅 WebGPU 光追','WebGPU RT only'),'webgpu'],[tr('Wasm 光追','Wasm RT'),'wasm']])
    add(tr('试玩采样宽度','Game render width'),'rays',[[tr('沿用游戏设置','Use game settings'),'project'],[tr('自适应','Adaptive'),'auto'],[tr('原生','Native'),'native'],320,640,960,1280,1920])
    add(tr('试玩抗锯齿','Game anti-aliasing'),'playAA',[[tr('沿用游戏设置','Use game settings'),'project'],[tr('关闭','Close'),'off'],['FXAA','fxaa'],['TAA','taa'],['SSAA ×2','ssaa2'],['SSAA ×4','ssaa4']])
    const answer=await panel(tr('偏好设置','Preferences'),body,[['',tr('取消','Cancel')],['save',tr('保存设置','Save preferences'),'primary']])
    if(!answer)return
    for(const [key,f] of Object.entries(fields))
        S.settings[key]=f.type==='checkbox'?f.checked:typeof S.settings[key]==='number'?+f.value:f.value
    setting('settings',S.settings);refreshSettings()
    if(!demo&&S.settings.check)act.diagnoseSoon()
    if(S.tab?.kind==='scene'&&S.tab.mode!=='source')await act.ensureScene(S.tab,{width:S.settings.preview})
    toast(tr('设置已保存，下次启动游戏将使用所选渲染器','Saved. The new renderer will be used the next time you play.'))
}
export function exportMenu() {
    if(demo)return act.sampleExport()
    const build=(name,label,glyph)=>[glyph,label,()=>act.run(name)]
    menu($('export'),[tr('导出游戏','Export game'),build('web',tr('网页 · ZIP 与独立 HTML','Web · ZIP and standalone HTML'),'Globe'),build('windows','Windows x64','Monitor'),
        build('linux','Linux x64','Server'),build('linux-live',tr('Linux 轻量版','Linux lightweight'),'Package'),
        build('linux-arm64','Linux ARM64','Cpu'),build('all',tr('全平台','All platforms'),'Boxes'),
        S.tab?.sequence?.data&&['Film',tr('导出当前时间轴…','Export timeline…'),S.tab.sequence.export],
        ['Package',tr('桌面导出与 DLSS…','Desktop export and DLSS…'),adapterExport],
        ['GitFork',tr('创建差分更新…','Create patch…'),patchMenu],
        ['Film',tr('视频与帧调试…','Video and frame debugging…'),()=>launch('/')],null,['PackageOpen',tr('发布工作台与历史构建','Release dashboard and builds'),()=>launch('/')],
        ['GitFork',tr('资源报告','Asset report'),()=>launch('/assets')],['Activity',tr('帧分析','Frame analysis'),()=>launch('/frames/index.html')],
        ['RefreshCw',tr('更新导入资源','Reimport assets'),()=>act.run('imports')],['CheckCheck',tr('构建环境检查','Check build environment'),()=>act.run('doctor')]])
}
export function products(row) {
    const body=el('div','stack scroller')
    adapterDetails(body,row)
    if(row.target==='patch')patchDetails(body,row)
    const files=[...row.files,{name:'SHA256SUMS.txt'}]
    for(const f of files){
        const a=el('a','row action solid')
        a.href='/files/'+encodeURIComponent(row.id)+'/'+encodeURIComponent(f.name)
        a.download=f.name
        a.append(icon('Download'),span(f.name,'fill truncate'),span(f.bytes?bytes(f.bytes):'','small muted'))
        body.append(a)
    }
    if(row.settings?.timeline){
        const config=()=>blob(JSON.stringify(row.settings,null,2)+'\n','film-settings.json','application/json')
        body.append(btn('SlidersHorizontal',tr('下载构建参数','Download build settings'),config,tr('下载构建参数','Download build settings'),'solid'))
    }
    const label={video:tr('影片','Movie'),patch:tr('差分更新','Patch')}[row.target]||row.target
    return panel(tr('导出完成 · ','Export complete · ')+label,body,[['ok',tr('完成','Done'),'primary']])
}
export async function standalone(path) {
    if(!await act.save(true))return
    const about=await request('/project')
    const level=about.levels.indexOf(path)
    if(level<0)throw Error(tr('独立编辑器需要 assets 下的场景文件','The standalone editor needs a scene in assets.'))
    toast(tr('正在启动独立场景编辑器…','Starting the standalone scene editor…'))
    const {url}=await request('/edit',{level})
    const box=el('div','stack')
    const link=el('a','action primary',tr('打开独立编辑器','Open standalone editor'))
    link.href=url;link.target='_blank';link.rel='noopener';box.append(link)
    await panel(tr('独立场景编辑器','Standalone scene editor'),box)
}
export function localNotice() {
    const box=el('div','stack scroller')
    box.append(el('p','dialog-text',tr('这里使用 Tenon 的 WebAssembly 和 WebGPU 光追编辑场景。修改保存在当前浏览器，可以下载完整工程。',
        'Tenon uses WebAssembly and WebGPU for ray-traced scene editing. Changes stay in this browser. You can download the full project.')),
        el('p','dialog-text',tr('F5 用当前资源和内置脚本试玩子午庭或浏览关卡。项目库可创建独立工程和导入 ZIP。编译 Bid 脚本、预制体发布和多端构建可用本机 Tenon SDK 完成。',
            'Press F5 to play Meridian or explore a level with your current assets and the built-in scripts. Create projects or import ZIP files in the library. Use the local Tenon SDK to compile Bid scripts, publish prefabs and build for multiple platforms.')),
        el('code','','tenon editor MyGame'),el('code','','tenon editor --projects ~/Games'))
    const link=el('a','action solid',tr('查看 SDK 与安装指南','SDK and installation guide'))
    link.href='https://github.com/datatype-tech/tenon/blob/main/guides/ide.md'
    link.target='_blank';link.rel='noopener';box.append(link)
    return panel(tr('Tenon 编辑器 · 浏览器演示','Tenon Editor · Web demo'),box,[['ok',tr('了解','Got it'),'primary']])
}
