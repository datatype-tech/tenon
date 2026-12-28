import {state as S,act,$,el,span,btn,icon,file,blank,base,dir,ext,bytes,textOf,names,typeOf,glyph,on,guard,debounce,
    fileIcon,url,demo,download,log,phone} from './core.js'
import {outlineFor} from './levels.js'
import {menu} from './dialogs.js'
import {group,pair,heading,properties,propertyActions} from './properties.js'
import {createMotion} from './motion-data.js'
import {materialInspector} from './surface-tab.js'
import {graphicsFields} from './graphics-fields.js'
import {hudFields} from './hud-fields.js'
import {controlFields} from './input-inspector.js'
import {timelineFields} from './timeline-inspector.js'
import {motionFields} from './motion-inspector.js'
import {thumbnail} from './resources.js'
import {standard} from './standard.js'
import {index,contextAt} from './symbols.js'
import {codeView} from './editor.js'
import {instantiate,compass} from './entities.js'

function outline(root,t){
    const info=index(t.path)
    const imports=info.imports,symbols=info.symbols.filter(s=>s.depth===0||s.type==='function'||s.type==='class')
    const list=group(root,'ListTree','符号大纲',String(symbols.length))
    list.className='stack symbol-list'
    for(const s of symbols){
        const fn=s.type==='function',cls=s.type==='class'
        const button=btn(cls?'Box':fn?'SquareFunction':s.import?'Import':'Variable',s.detail,
            ()=>act.goto(t.path,s.line,s.column),s.signature,'symbol',14)
        button.querySelector('svg').classList.add(cls?'type':fn?'fn':'var')
        button.style.paddingLeft=(8+s.depth*14)+'px'
        button.append(el('small','',s.line));button.dataset.line=s.line
        list.append(button)
    }
    if(!symbols.length)list.append(span('此脚本还没有声明','small muted'))
    if(imports.length){
        const modules=group(root,'Import','导入模块',String(imports.length))
        modules.className='stack symbol-list'
        for(const imp of imports){
            const link=btn('Braces',imp.path,()=>act.goto(imp.path,standard(imp.name)?.line||1),imp.name,'symbol',14)
            link.disabled=!file(imp.path)
            modules.append(link)
        }
    }
}
function edges(root,path) {
    const graph=S.graph
    if(!graph)return
    for(const [k,title] of [['to','被引用'],['from','依赖项']]){
        const all=graph.edges.filter(e=>e[k]===path)
        if(!all.length)continue
        const box=group(root,'GitFork',title,String(all.length))
        box.className='stack symbol-list'
        const other=k==='to'?'from':'to',seen=new Set()
        for(const edge of all) {
            const name=edge[other]
            if(seen.has(name))continue
            seen.add(name)
            const ref=btn('Link2',name,()=>k==='to'&&edge.line?act.goto(name,edge.line):act.open(name),base(name),'symbol',14)
            ref.disabled=!file(name);box.append(ref)
            if(seen.size===10)break
        }
        box.append(btn('ExternalLink','全部引用',()=>act.references(path),'查看全部引用','symbol',14))
    }
}
function asset(root,f,selected) {
    const kind=typeOf(f)
    heading(root,glyph[kind]||'File',base(f.path),names[kind]||'文件',a=>act.fileMenu(f,a))
    const details=group(root,'File','文件信息')
    if(selected&&['image','model','scene','texture','font'].includes(kind)){
        const box=el('div','resource-box')
        thumbnail(f,box)
        details.append(box)
    }
    if(selected&&kind==='audio'){
        const audio=el('audio');audio.controls=true;audio.src=url('media',f.path);details.append(audio)
    }
    details.append(span(f.path,'file-path'))
    pair(details,'大小',bytes(f.size||0))
    if(f.dimensions)pair(details,'尺寸',f.dimensions)
    if(f.mesh){
        const mesh=group(root,'Box','模型数据')
        for(const [key,label] of Object.entries({vertices:'顶点',triangles:'三角形',materials:'材质',joints:'关节',morphs:'变形目标'}))
            if(f.mesh[key]!=null)pair(mesh,label,f.mesh[key].toLocaleString())
        pair(mesh,'动画片段',f.mesh.clips.length)
        for(const c of f.mesh.clips)pair(mesh,c.name,c.duration.toFixed(2)+' s')
    }
    if(f.duration)pair(details,'时长',f.duration)
    if(f.cm)pair(details,'编码','UTF-8'+(f.bom?' BOM':'')+' · '+f.eol)
    if(selected)details.append(btn('ExternalLink','打开文件',()=>act.open(f.path),'打开文件','solid',14))
    details.append(btn('ClipboardCopy','复制路径',()=>act.copyText(f.path),'复制路径','solid',14))
    if(f.mesh?.clips.length)details.append(btn('Activity','创建动画图',()=>createMotion(f),'创建动画图','solid',14))
    if(S.scene&&kind==='material')details.append(
        btn('Link','绑定选中物体',()=>act.useMaterial(f.path),'绑定选中物体','primary',14),
        btn('Plus','加入关卡',()=>act.useMaterial(f.path,null,true),'加入关卡','solid',14))
    if(S.scene&&act.model(f))details.append(btn('Box','添加模型到场景',()=>act.addModel(f.path,undefined,undefined,f.shot),
        f.shot?.clip?'连同动作添加到场景':'添加到当前场景','primary',14))
    if(kind==='prefab'&&S.scene&&!demo){
        const item=S.scene.prefabs.items.find(i=>i.name+'.tnpf'===base(f.path))
        if(item)details.append(btn('Boxes','添加到当前场景',async()=>{
            await act.open(S.scene.path,'visual');await instantiate(item,'Game')
        },'添加到当前场景','primary',14))
    }
    edges(root,f.path)
}
function draw() {
    const root=$('inspector')
    const previous=root.dataset.key
    const t=S.tab
    const key=(S.asset||t?.path||'')+S.inspecting+(S.selected||'')
    const scroll=previous===key?root.scrollTop:0
    root.dataset.key=key
    root.replaceChildren()
    if(S.inspecting==='asset'&&file(S.asset))asset(root,file(S.asset),true)
    else if(!t)root.append(blank('SlidersHorizontal','选择一个资源或实体'))
    else if(t.kind==='material'&&t.mode!=='source'&&t.surface?.props)materialInspector(root,t,heading,edges)
    else if(t.kind==='graphics'&&t.mode!=='source'&&t.graphics?.data)graphicsFields(root,t.graphics,group,heading)
    else if(t.kind==='hud'&&t.mode!=='source'&&t.hud?.data)hudFields(root,t.hud,group,heading)
    else if(t.kind==='controls'&&t.mode!=='source'&&t.inputMap?.data)controlFields(root,t.inputMap,group,heading)
    else if(t.kind==='timeline'&&t.mode!=='source'&&t.sequence?.data)timelineFields(root,t.sequence,group,heading)
    else if(t.kind==='motion'&&t.mode!=='source'&&t.machine?.data)motionFields(root,t.machine,group,heading)
    else if(t.kind==='player')act.playerInspector(root)
    else if(S.inspecting==='file')asset(root,t,false)
    else if(t.kind==='scene'&&t.mode!=='source'&&t.path===S.scene?.path)properties(root)
    else if(t.kind==='script'){
        heading(root,'Braces',base(t.path),'Bid  ·  '+t.cm.doc.lines+' 行'+(t.editable?'':'  ·  只读'))
        outline(root,t);edges(root,t.path)
    }else if(t.kind==='scene'&&t.mode==='source'){
        heading(root,'Box',base(t.path),'场景源码')
        const names=outlineFor(t),issue=S.issues.find(i=>i.path===t.path&&i.source==='TML')
        if(!names)root.append(issue?blank('CircleAlert','TML 语法错误',issue.message):blank('LoaderCircle','正在读取实体'))
        else{
            const entities=group(root,'Layers','实体',String(names.length))
            entities.className='stack symbol-list'
            for(const n of names)entities.append(btn('Box',n.name,()=>act.goto(t.path,n.line),n.name,'symbol',14))
        }
    }else if(t.kind==='scene'&&t.mode!=='source')root.append(blank('LoaderCircle','正在读取场景'))
    else asset(root,t,false)
    root.scrollTop=scroll
}
export function inspector() {
    propertyActions()
    act.drawInspector=draw
    act.inspectorMenu=()=>menu($('right-mode'),[
        ['SlidersHorizontal','跟随当前选择',()=>act.inspect()],['File','文件信息',()=>act.inspect('file')],
        ['GitFork','引用关系',()=>act.references(S.asset||S.tab?.path)],['History','历史版本',()=>act.dock('history')],
        null,['PanelRightClose','隐藏检查器',()=>act.toggle('right',false)]])
    on('active',draw)
    on('sdk',()=>{if(S.tab?.kind==='script')draw()})
    on('graph',()=>{if(!['scene','timeline','motion','controls','hud','graphics','material'].includes(S.tab?.kind)||S.asset)draw()})
    on('scene',view=>compass(view.model))
    on('change',debounce(t=>{if(t===S.tab&&t.kind==='script')draw()},450))
    on('cursor',line=>{
        const list=$('inspector').querySelectorAll('.symbol[data-line]')
        const active=[...list].findLast(n=>+n.dataset.line<=line)
        for(const row of list)row.classList.toggle('current',row===active)
    })
}
