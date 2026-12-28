import {$,state as S,act,el,btn,span,icon,input,bytes,setting,demo,log,toast,request,base,guard,modified,blob} from './core.js'
import {menu,panel} from './dialogs.js'
import {refreshSettings} from './editor.js'

function launch(path) {window.open(path,'_blank','noopener')}
export function projectMenu(){
    menu($('project'),[S.project.title+(demo?' · 浏览器项目':''),
        demo&&['Folders','项目库 · 新建与导入',act.library],S.project.hub&&['Folders','工作区项目',()=>location.assign(S.project.hub)],
        ['FilePlus','新建脚本',()=>act.newFile('script',''),'Ctrl N'],
        ['Search','快速打开',()=>act.palette(),'Ctrl P'],['Command','命令面板',()=>act.palette('commands'),'Ctrl Shift P'],
        ['SaveAll','全部保存',()=>act.save(true),'Ctrl Shift S'],['RefreshCw','刷新工程',()=>act.refresh(true)],null,
        ['Layers','场景与关卡',()=>act.side('hierarchy')],['FolderOpen','资源管理器',()=>act.dock('assets')],
        ['Network','资源依赖图',()=>act.openLinks()],
        ['SwatchBook','材质编辑器',act.openSurfaces],
        ['Aperture','画质设置',act.openGraphics],
        ['LayoutTemplate','游戏界面',act.openHUD],['Gamepad2','操作设置',act.openControls],
        ['History','历史与回收站',()=>act.dock('history')],['Settings','偏好设置',preferences,'Ctrl ,'],
        ['BookOpen','使用指南',()=>act.open('$sdk/guides/ide.md')],['Keyboard','快捷键',()=>$('shortcuts').click(),'F1'],
        demo&&['Info','关于浏览器演示',localNotice],null,['Info','开源许可',()=>launch('notices.txt')]].filter(i=>i!==''))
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
    add('代码字号','font',[12,13,14,15,16,17,18,20,22,24])
    add('缩进空格','tabSize',[2,4,8])
    add('自动换行','wrap')
    add('Bid 函数参数提示','signatures')
    add('停止输入后自动保存','autosave')
    if(!demo)add('实时 Bid 检查','check')
    else add('视口渲染器','viewport',[['优先 WebGPU','auto'],['仅 WebGPU','webgpu'],['Wasm 光追','wasm']])
    add('光追视口宽度','preview',[640,960,1280,1600,1920])
    add('试玩渲染器','output',[['WebGPU 光追','webgpu'],['自动选择光追后端','auto']])
    add('试玩采样宽度','rays',[['沿用游戏设置','project'],['自适应','auto'],['原生','native'],320,640,960,1280,1920])
    add('试玩抗锯齿','playAA',[['沿用游戏设置','project'],['关闭','off'],['FXAA','fxaa'],['TAA','taa'],['SSAA ×2','ssaa2'],['SSAA ×4','ssaa4']])
    const answer=await panel('偏好设置',body,[['','取消'],['save','保存设置','primary']])
    if(!answer)return
    for(const [key,f] of Object.entries(fields))
        S.settings[key]=f.type==='checkbox'?f.checked:typeof S.settings[key]==='number'?+f.value:f.value
    setting('settings',S.settings);refreshSettings()
    if(!demo&&S.settings.check)act.diagnoseSoon()
    if(S.tab?.kind==='scene'&&S.tab.mode!=='source')await act.ensureScene(S.tab,{width:S.settings.preview})
    toast('设置已保存，下次启动游戏将使用所选渲染器')
}
export function exportMenu() {
    if(demo)return act.sampleExport()
    const build=(name,label,glyph)=>[glyph,label,()=>act.run(name)]
    menu($('export'),['导出游戏',build('web','网页 · ZIP 与独立 HTML','Globe'),build('windows','Windows x64','Monitor'),
        build('linux','Linux x64','Server'),build('linux-live','Linux 轻量版','Package'),
        build('linux-arm64','Linux ARM64','Cpu'),build('all','全平台','Boxes'),
        S.tab?.sequence?.data&&['Film','导出当前时间轴…',S.tab.sequence.export],
        ['Film','视频与帧调试…',()=>launch('/')],null,['PackageOpen','发布工作台与历史构建',()=>launch('/')],
        ['GitFork','资源报告',()=>launch('/assets')],['Activity','帧分析',()=>launch('/frames/index.html')],
        ['RefreshCw','更新导入资源',()=>act.run('imports')],['CheckCheck','构建环境检查',()=>act.run('doctor')]])
}
export function products(row) {
    const body=el('div','stack scroller')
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
        body.append(btn('SlidersHorizontal','下载构建参数',config,'下载构建参数','solid'))
    }
    return panel('导出完成 · '+(row.target==='video'?'影片':row.target),body,[['ok','完成','primary']])
}
export async function standalone(path) {
    if(!await act.save(true))return
    const about=await request('/project')
    const level=about.levels.indexOf(path)
    if(level<0)throw Error('独立编辑器需要 assets 下的场景文件')
    toast('正在启动独立场景编辑器…')
    const {url}=await request('/edit',{level})
    const box=el('div','stack')
    const link=el('a','action primary','打开独立编辑器')
    link.href=url;link.target='_blank';link.rel='noopener';box.append(link)
    await panel('独立场景编辑器',box)
}
export function localNotice() {
    const box=el('div','stack scroller')
    box.append(el('p','dialog-text','这里使用 Tenon 的 WebAssembly 和 WebGPU 光追编辑场景。修改保存在当前浏览器，可以下载完整工程。'),
        el('p','dialog-text','F5 用当前资源和内置脚本试玩子午庭或浏览关卡。项目库可创建独立工程和导入 ZIP。编译 Bid 脚本、预制体发布和多端构建可用本机 Tenon SDK 完成。'),
        el('code','','tenon editor MyGame'),el('code','','tenon editor --projects ~/Games'))
    const link=el('a','action solid','查看 SDK 与安装指南')
    link.href='https://github.com/datatype-tech/tenon/blob/main/guides/ide.md'
    link.target='_blank';link.rel='noopener';box.append(link)
    return panel('Tenon 编辑器 · 浏览器演示',box,[['ok','了解','primary']])
}
