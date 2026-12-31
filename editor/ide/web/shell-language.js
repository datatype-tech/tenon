import {english} from './project-language.js'

/** Translate only index.html, before the first project file or editable widget is mounted. */
const chrome={
    '工程菜单':'Project menu','编辑器':'Editor','快速打开':'Quick Open','运行控制':'Playback',
    '保存并试玩':'Save and play','运行':'Play','试玩选项':'Play options','暂停或继续':'Pause or resume',
    '前进一步':'Step forward','停止':'Stop','侧栏':'Sidebar','底部面板':'Bottom panel',
    '检查器':'Inspector','全部保存':'Save all','保存':'Save','构建与导出':'Build and export',
    '导出':'Export','工作区':'Workspace','场景层级':'Scene hierarchy','工程文件':'Project files',
    '全局搜索':'Search in project','运行和调试':'Run and debug','引擎与文档':'Engine and guides',
    '快捷键':'Keyboard shortcuts','偏好设置':'Preferences','编辑区域':'Editor area',
    '新建文件':'New file','拆分代码与视口':'Split code and viewport','专注模式':'Focus mode',
    'Shift 空格':'Shift Space','文档操作':'Document actions','后退':'Back','前进':'Forward',
    '撤销':'Undo','重做':'Redo','场景':'Scene','源码':'Code','光追场景预览':'Ray-traced scene preview',
    '选取':'Select','向右拖框包围，向左拖框相交':'Drag right to enclose, left to intersect',
    '移动':'Move','旋转':'Rotate','缩放':'Scale','环绕视角':'Orbit','定位选中实体':'Frame selection',
    '相机与视角':'Camera and views','相机':'Camera','构图辅助线':'Composition guides',
    '生成世界分区与远景模型':'Build world partitions and HLODs','生成导航网格':'Build navigation mesh',
    '渲染设置':'Rendering','重置视角':'Reset view','正在打开工程…':'Opening project…',
    '切换检查内容':'Inspector options','资源管理器':'Assets','控制台':'Console','问题':'Problems',
    '引用':'References','历史':'History','展开面板':'Expand panel','收起面板':'Collapse panel',
    '转到行':'Go to line','当前文档':'Current document'
}

function translate(text){
    return text.split(' · ').map(word=>Object.hasOwn(chrome,word)?chrome[word]:word).join(' · ')
}

export function shellLanguage(){
    if(!english())return
    document.documentElement.lang='en'
    for(const element of document.querySelectorAll('[title],[aria-label],[alt]')){
        for(const key of ['title','aria-label','alt']){
            const value=element.getAttribute(key)
            if(value)element.setAttribute(key,translate(value))
        }
    }
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
    while(walker.nextNode()){
        const node=walker.currentNode
        if(Object.hasOwn(chrome,node.data))node.data=chrome[node.data]
    }
}
