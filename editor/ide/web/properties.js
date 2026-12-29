import {$,el,span,btn,icon,guard,state as S,act,file,dir,base,join,tabFor,demo,toast,on,emit,debounce} from './core.js'
import {object,entity,bind} from './scene.js'
import {entities} from './explorer.js'
import {nodeMenu,entityMenu,publish} from './entities.js'
import {bindings} from './bindings.js'
import {many,selected,clearPick} from './selection.js'
import {batchToolbar,batchMenu,canUnwrap,ungroup} from './batch.js'
import {shared} from './batch-fields.js'
import {linked} from './structure.js'
import {openSurfaces,materialLink} from './surface-editor.js'
import {enableProxies,proxyGroup} from './route-proxy.js'
import {controls} from './fields.js'
import {changeField,clearFields,validFields} from './changes.js'
import {confirm} from './dialogs.js'

export function group(body,glyph,title,meta) {
    const block=el('details','property-group');block.open=true
    const summary=el('summary','row')
    summary.append(icon('ChevronRight',13),icon(glyph,15),span(title,'fill truncate'))
    if(meta)summary.append(span(meta,'muted small'))
    const box=el('div','group-content stack')
    block.append(summary,box)
    body.append(block)
    return box
}
export function heading(root,glyph,title,detail,more) {
    const head=el('div','inspector-name row')
    const name=el('div','stack fill')
    name.append(span(title,'truncate bright'),span(detail,'truncate muted small'))
    head.append(icon(glyph,21),name)
    if(more)head.append(btn('Ellipsis','更多操作',()=>more(head.lastChild),'','tiny'))
    root.append(head)
}
export function pair(box,name,value) {
    const row=el('div','row info-pair')
    row.append(span(name,'muted'),span(value,'truncate'))
    row.title=String(value);box.append(row)
}
let footer,applyBtn
const transform=['pos','rot','size']
const slots=['target','direction','up','fov','aperture','focus','ortho','near','far']
function status() {
    if(!footer?.isConnected)return
    footer.hidden=!S.tab?.fields?.size
    applyBtn.disabled=!validFields(S.tab)
    applyBtn.lastChild.textContent=applyBtn.disabled?'数值无效':'应用修改'
}
function reset() {clearFields(S.tab);act.drawInspector()}
function actions(root) {
    footer=el('div','property-apply row')
    applyBtn=btn('Check','应用并预览',act.applyFields,'应用修改','primary fill',15)
    footer.append(btn('RotateCcw','重置尚未应用的值',reset,'重置','solid',14),applyBtn)
    root.append(footer);status()
}
function prefab(root,name) {
    const data=S.scene.prefabs
    const link=data.links.find(l=>l.entity===name||l.entity===data.owners[name])
    if(!link)return
    const box=group(root,'Boxes',link.prefab,'预制体')
    const change=op=>act.patch([{op,entity:link.entity,version:link.latest}],link.entity)
    if(link.error)box.append(span(link.error,'error small'))
    pair(box,'版本',link.version.slice(0,10))
    pair(box,'覆盖项',link.overrides?.length||0)
    for(const item of link.overrides||[])box.append(span(item,'small muted'))
    const actions=el('div','row wrapping')
    if(link.latest&&link.version!==link.latest)actions.append(btn('RefreshCw','更新并合并覆盖项',()=>change('sync'),'更新','solid',14))
    if(link.latest)actions.append(btn('RotateCcw','还原至最新版本',async()=>{
        if(await confirm('还原预制体','清除实例覆盖项并恢复至最新版本。','还原'))await change('revert')
    },'还原','solid',14))
    actions.append(btn('Unlink','断开关联',()=>change('detach'),'解除','solid',14))
    if(link.nested)actions.append(btn('PackageOpen','解包一层',()=>change('unpack'),'解包','solid',14))
    box.append(actions)
}
function objectFields(root,n,batch) {
    const name=n.name,type=n.properties.type||n.kind,scene=S.scene
    const buffer=el('div')
    controls(document,buffer,n,scene.model,S.tab.fields?.get(name)||{},batch?.change||changeField.bind(null,S.tab),id=>act.select(id),true)
    let transformBox,lensBox,styleBox,colliderBox
    for(const row of buffer.querySelectorAll('.field')) {
        const key=row.querySelector('input[type=number],select')?.name.split('.')[0]
        if(!key||batch&&!batch.keep(row,key))continue
        const vector=!!row.querySelector('input[name$=".2"]')
        row.dataset.key=key
        if(vector){
            const ids=['X','Y','Z'],color=!!row.querySelector('input[type=color]')
            for(const [i,item] of [...row.querySelectorAll('[type=number]')].entries()){
                const wrap=el('label','vector-input '+(color?'colour':'axis-'+i))
                item.replaceWith(wrap)
                wrap.append(span((color?'RGB':ids)[i]),item)
            }
        }
        if(transform.includes(key)){
            transformBox??=group(root,'Move3d','变换','局部')
            transformBox.append(row)
        }else if(key.startsWith('collider')){
            colliderBox??=proxyGroup(root,group)
            colliderBox.append(row)
        }else if(slots.includes(key)){
            lensBox??=group(root,type==='camera'?'Camera':'Compass',type==='camera'?'镜头':'方向')
            lensBox.append(row)
        }else{
            const label=batch?'共同属性':['point','light','rect','spot','sun','sky'].includes(type)?'照明':type==='camera'?'后期处理':'材质与表面'
            styleBox??=group(root,'Palette',label)
            styleBox.append(row)
        }
    }
    if(batch){
        if(!transformBox&&!styleBox&&!lensBox)root.append(span('没有可一起编辑的属性','batch-note muted'))
        batch.arrange(root,group)
        root.append(btn('Check','结束多选 · Esc',clearPick,'仅保留 '+name,'batch-clear solid'))
        return
    }
    bindings(root,name,group)
    if(!demo)prefab(root,name)
    const props=group(root,'Box','实体信息')
    const parent=scene.handles.get(n.parent)?.name||'—'
    if(linked(scene,name))pair(props,'父实体',parent)
    else{
        const row=el('div','row info-pair')
        row.append(span('父实体','muted'),btn('ListTree','更改父实体',()=>act.chooseParent(name),parent,'tiny parent',13))
        props.append(row)
    }
    pair(props,'场景编号','#'+n.handle)
    if(canUnwrap(name))props.append(btn('Folders','解组 · Ctrl Shift G',()=>ungroup(name),'解组','solid',14))
    const material=n.properties.material
    if(material)props.append(btn('SwatchBook','定位材质',()=>act.select(material),material,'solid',14))
    if(!demo)props.append(btn('Boxes','发布为预制体',()=>publish(name),'发布为预制体','solid',14))
}
export function properties(root) {
    const n=object(S.selected)
    const model=S.scene.model
    if(!n||n.name==='Game'){
        heading(root,'Box',base(S.scene.path),'TML 场景')
        const info=group(root,'Activity','场景统计')
        pair(info,'声明',model.declarations);pair(info,'三角形',model.triangles.toLocaleString())
        pair(info,'灯光',model.lights);pair(info,'材质',model.materials)
        info.append(btn('Plus','添加实体',()=>entityMenu(info.lastChild,'Game'),'添加实体','solid'))
        actions(root)
        if(n)bind(n,root)
        return
    }
    if(many()){
        heading(root,'Boxes','已选 '+selected().length+' 个实体','主实体 · '+n.name,batchMenu)
        batchToolbar(root)
        materialLink(root,S.scene,n.name)
        objectFields(root,n,shared())
        actions(root);bind(n,root)
        return
    }
    const type=n.properties.type||n.kind
    heading(root,entities[type]||'Box',n.name,type+'  ·  #'+n.handle,a=>nodeMenu(a,n.name))
    materialLink(root,S.scene,n.name)
    objectFields(root,n)
    actions(root);bind(n,root)
}
export function propertyActions() {
    enableProxies()
    act.openSurfaces=openSurfaces
    on('fields',status)
    $('inspector').addEventListener('keydown',e=>{
        if(!S.tab?.fields?.size||e.isComposing)return
        if(e.key==='Enter'){e.preventDefault();guard(act.applyFields)()}
        if(e.key==='Escape'){e.preventDefault();reset()}
    })
}
