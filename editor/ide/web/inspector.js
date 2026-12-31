import {tr,state as S,act,$,el,span,btn,icon,file,blank,base,dir,ext,bytes,textOf,names,typeOf,glyph,on,guard,debounce,
    fileIcon,url,demo,download,log,phone} from './core.js'
import {outlineFor} from './levels.js'
import {menu} from './dialogs.js'
import {group,pair,heading,properties,propertyActions} from './properties.js'
import {createMotion} from './motion-data.js'
import {landFields} from './land-fields.js'
import {physicsFields} from './physics-fields.js'
import {fxFields} from './fx-fields.js'
import {matchFields} from './match-fields.js'
import {rigFields} from './rig-fields.js'
import {materialInspector} from './surface-tab.js'
import {abilityFields} from './ability-fields.js'
import {behaviorFields} from './behavior-fields.js'
import {logicFields} from './logic-fields.js'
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
    const list=group(root,'ListTree',tr('符号大纲','Outline'),String(symbols.length))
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
    if(!symbols.length)list.append(span(tr('此脚本还没有声明','No declarations yet'),'small muted'))
    if(imports.length){
        const modules=group(root,'Import',tr('导入模块','Imported modules'),String(imports.length))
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
    for(const [k,title] of [['to',tr('被引用','Used by')],['from',tr('依赖项','Dependencies')]]){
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
        box.append(btn('ExternalLink',tr('全部引用','All references'),()=>act.references(path),tr('查看全部引用','View all references'),'symbol',14))
    }
}
function asset(root,f,selected) {
    const kind=typeOf(f)
    heading(root,glyph[kind]||'File',base(f.path),names[kind]||tr('文件','File'),a=>act.fileMenu(f,a))
    const details=group(root,'File',tr('文件信息','File info'))
    if(selected&&['image','model','scene','texture','font'].includes(kind)){
        const box=el('div','resource-box')
        thumbnail(f,box)
        details.append(box)
    }
    if(selected&&kind==='audio'){
        const audio=el('audio');audio.controls=true;audio.src=url('media',f.path);details.append(audio)
    }
    details.append(span(f.path,'file-path'))
    pair(details,tr('大小','Size'),bytes(f.size||0))
    if(f.dimensions)pair(details,tr('尺寸','Dimensions'),f.dimensions)
    if(f.mesh){
        const mesh=group(root,'Box',tr('模型数据','Model details'))
        for(const [key,label] of Object.entries({vertices:tr('顶点','Vertices'),triangles:tr('三角形','Triangles'),materials:tr('材质','Material'),joints:tr('关节','Joints'),morphs:tr('变形目标','Morph targets')}))
            if(f.mesh[key]!=null)pair(mesh,label,f.mesh[key].toLocaleString())
        pair(mesh,tr('动画片段','Animation clips'),f.mesh.clips.length)
        for(const c of f.mesh.clips)pair(mesh,c.name,c.duration.toFixed(2)+' s')
    }
    if(f.duration)pair(details,tr('时长','Duration'),f.duration)
    if(f.cm)pair(details,tr('编码','Encoding'),'UTF-8'+(f.bom?' BOM':'')+' · '+f.eol)
    if(selected)details.append(btn('ExternalLink',tr('打开文件','Open file'),()=>act.open(f.path),tr('打开文件','Open file'),'solid',14))
    details.append(btn('ClipboardCopy',tr('复制路径','Copy path'),()=>act.copyText(f.path),tr('复制路径','Copy path'),'solid',14))
    if(f.mesh?.clips.length)details.append(btn('Activity',tr('创建动画图','Create animation graph'),()=>createMotion(f),tr('创建动画图','Create animation graph'),'solid',14))
    if(S.scene&&kind==='material')details.append(
        btn('Link',tr('绑定选中物体','Bind to selected object'),()=>act.useMaterial(f.path),tr('绑定选中物体','Bind to selected object'),'primary',14),
        btn('Plus',tr('加入关卡','Add to level'),()=>act.useMaterial(f.path,null,true),tr('加入关卡','Add to level'),'solid',14))
    if(S.scene&&typeOf(f)==='terrain')details.append(btn('Map',tr('放置地形','Place terrain'),()=>act.addTerrain(f.path),tr('放置地形','Place terrain'),'solid'))
    if(S.scene&&typeOf(f)==='effect')details.append(btn('Sparkles',tr('放置特效','Place effect'),()=>act.addEffect(f.path),tr('放置特效','Place effect'),'solid'))
    if(S.scene&&(act.model(f)||act.paged(f)))details.append(btn('Box',tr('添加模型到场景','Add model to scene'),()=>act.addModel(f.path,undefined,undefined,f.shot),
        f.shot?.clip?tr('连同动作添加到场景','Add model and animation'):tr('添加到当前场景','Add to this scene'),'primary',14))
    if(kind==='prefab'&&S.scene&&!demo){
        const item=S.scene.prefabs.items.find(i=>i.name+'.tnpf'===base(f.path))
        if(item)details.append(btn('Boxes',tr('添加到当前场景','Add to this scene'),async()=>{
            await act.open(S.scene.path,'visual');await instantiate(item,'Game')
        },tr('添加到当前场景','Add to this scene'),'primary',14))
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
    else if(!t)root.append(blank('SlidersHorizontal',tr('选择一个资源或实体','Select an asset or entity')))
    else if(t.kind==='terrain'&&t.mode!=='source'&&t.land?.data)landFields(root,t.land,group,heading)
    else if(t.kind==='physics'&&t.mode!=='source'&&t.ph?.data)physicsFields(root,t.ph,group,heading)
    else if(t.kind==='effect'&&t.mode!=='source'&&t.fx?.data)fxFields(root,t.fx,group,heading)
    else if(t.kind==='match'&&t.mode!=='source'&&t.match?.data)matchFields(root,t.match,group,heading)
    else if(t.kind==='rig'&&t.mode!=='source'&&t.rig?.data)rigFields(root,t.rig,group,heading)
    else if(t.kind==='material'&&t.mode!=='source'&&t.surface?.props)materialInspector(root,t,heading,edges)
    else if(t.kind==='abilities'&&t.mode!=='source'&&t.abilities?.data)abilityFields(root,t.abilities,group,heading)
    else if(t.kind==='behavior'&&t.mode!=='source'&&t.behavior?.data)behaviorFields(root,t.behavior,group,heading)
    else if(t.kind==='logic'&&t.mode!=='source'&&t.logic?.data)logicFields(root,t.logic,group,heading)
    else if(t.kind==='graphics'&&t.mode!=='source'&&t.graphics?.data)graphicsFields(root,t.graphics,group,heading)
    else if(t.kind==='hud'&&t.mode!=='source'&&t.hud?.data)hudFields(root,t.hud,group,heading)
    else if(t.kind==='controls'&&t.mode!=='source'&&t.inputMap?.data)controlFields(root,t.inputMap,group,heading)
    else if(t.kind==='timeline'&&t.mode!=='source'&&t.sequence?.data)timelineFields(root,t.sequence,group,heading)
    else if(t.kind==='motion'&&t.mode!=='source'&&t.machine?.data)motionFields(root,t.machine,group,heading)
    else if(t.kind==='player')act.playerInspector(root)
    else if(S.inspecting==='file')asset(root,t,false)
    else if(t.kind==='scene'&&t.mode!=='source'&&t.path===S.scene?.path)properties(root)
    else if(t.kind==='script'){
        heading(root,'Braces',base(t.path),'Bid  ·  '+t.cm.doc.lines+tr(' 行',' lines')+(t.editable?'':tr('  ·  只读','  ·  Read only')))
        outline(root,t);edges(root,t.path)
    }else if(t.kind==='scene'&&t.mode==='source'){
        heading(root,'Box',base(t.path),tr('场景源码','Scene source'))
        const names=outlineFor(t),issue=S.issues.find(i=>i.path===t.path&&i.source==='TML')
        if(!names)root.append(issue?blank('CircleAlert',tr('TML 语法错误','TML syntax error'),issue.message):blank('LoaderCircle',tr('正在读取实体','Reading entity')))
        else{
            const entities=group(root,'Layers',tr('实体','Entity'),String(names.length))
            entities.className='stack symbol-list'
            for(const n of names)entities.append(btn('Box',n.name,()=>act.goto(t.path,n.line),n.name,'symbol',14))
        }
    }else if(t.kind==='scene'&&t.mode!=='source')root.append(blank('LoaderCircle',tr('正在读取场景','Reading scene')))
    else asset(root,t,false)
    root.scrollTop=scroll
}
export function inspector() {
    propertyActions()
    act.drawInspector=draw
    act.inspectorMenu=()=>menu($('right-mode'),[
        ['SlidersHorizontal',tr('跟随当前选择','Follow selection'),()=>act.inspect()],['File',tr('文件信息','File info'),()=>act.inspect('file')],
        ['GitFork',tr('引用关系','References'),()=>act.references(S.asset||S.tab?.path)],['History',tr('历史版本','History'),()=>act.dock('history')],
        null,['PanelRightClose',tr('隐藏检查器','Hide inspector'),()=>act.toggle('right',false)]])
    on('active',draw)
    on('sdk',()=>{if(S.tab?.kind==='script')draw()})
    on('graph',()=>{if(!['scene','timeline','motion','controls','hud','logic','behavior','abilities','graphics','material','match','rig','effect','physics','terrain'].includes(S.tab?.kind)||S.asset)draw()})
    on('scene',view=>compass(view.model))
    on('change',debounce(t=>{if(t===S.tab&&t.kind==='script')draw()},450))
    on('cursor',line=>{
        const list=$('inspector').querySelectorAll('.symbol[data-line]')
        const active=[...list].findLast(n=>+n.dataset.line<=line)
        for(const row of list)row.classList.toggle('current',row===active)
    })
}
