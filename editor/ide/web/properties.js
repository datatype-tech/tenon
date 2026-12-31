import {tr,$,el,span,btn,icon,guard,state as S,act,file,dir,base,join,tabFor,demo,toast,on,emit,debounce} from './core.js'
import {object,entity,bind} from './scene.js'
import {entities} from './explorer.js'
import {nodeMenu,entityMenu,publish} from './entities.js'
import {bindings} from './bindings.js'
import {many,selected,clearPick} from './selection.js'
import {batchToolbar,batchMenu,canUnwrap,ungroup} from './batch.js'
import {shared} from './batch-fields.js'
import {linked} from './structure.js'
import {openSurfaces,materialLink} from './surface-editor.js'
import {imageLinks} from './surface-sources.js'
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
    if(more)head.append(btn('Ellipsis',tr('更多操作','More actions'),()=>more(head.lastChild),'','tiny'))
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
    applyBtn.lastChild.textContent=applyBtn.disabled?tr('数值无效','Invalid value'):tr('应用修改','Apply changes')
}
function reset() {clearFields(S.tab);act.drawInspector()}
function actions(root) {
    footer=el('div','property-apply row')
    applyBtn=btn('Check',tr('应用并预览','Apply and preview'),act.applyFields,tr('应用修改','Apply changes'),'primary fill',15)
    footer.append(btn('RotateCcw',tr('重置尚未应用的值','Reset pending values'),reset,tr('重置','Reset'),'solid',14),applyBtn)
    root.append(footer);status()
}
function prefab(root,name) {
    const data=S.scene.prefabs
    const link=data.links.find(l=>l.entity===name||l.entity===data.owners[name])
    if(!link)return
    const box=group(root,'Boxes',link.prefab,tr('预制体','Prefab'))
    const change=op=>act.patch([{op,entity:link.entity,version:link.latest}],link.entity)
    if(link.error)box.append(span(link.error,'error small'))
    pair(box,tr('版本','Version'),link.version.slice(0,10))
    pair(box,tr('覆盖项','Overrides'),link.overrides?.length||0)
    for(const item of link.overrides||[])box.append(span(item,'small muted'))
    const actions=el('div','row wrapping')
    if(link.latest&&link.version!==link.latest)actions.append(btn('RefreshCw',tr('更新并合并覆盖项','Update and merge overrides'),()=>change('sync'),tr('更新','Update'),'solid',14))
    if(link.latest)actions.append(btn('RotateCcw',tr('还原至最新版本','Restore latest version'),async()=>{
        if(await confirm(tr('还原预制体','Restore prefab'),tr('清除实例覆盖项并恢复至最新版本。','Clear instance overrides and restore the latest version.'),tr('还原','Restore')))await change('revert')
    },tr('还原','Restore'),'solid',14))
    actions.append(btn('Unlink',tr('断开关联','Unlink'),()=>change('detach'),tr('解除','Detach'),'solid',14))
    if(link.nested)actions.append(btn('PackageOpen',tr('解包一层','Unpack one level'),()=>change('unpack'),tr('解包','Unpack'),'solid',14))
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
            transformBox??=group(root,'Move3d',tr('变换','Transform'),tr('局部','Local'))
            transformBox.append(row)
        }else if(key.startsWith('collider')){
            colliderBox??=proxyGroup(root,group)
            colliderBox.append(row)
        }else if(slots.includes(key)){
            lensBox??=group(root,type==='camera'?'Camera':'Compass',type==='camera'?tr('镜头','Lens'):tr('方向','Direction'))
            lensBox.append(row)
        }else{
            const label=batch?tr('共同属性','Shared properties'):['point','light','rect','spot','sun','sky'].includes(type)?tr('照明',
                'Lighting'):type==='camera'?tr('后期处理','Post-processing'):tr('材质与表面','Materials and surfaces')
            styleBox??=group(root,'Palette',label)
            styleBox.append(row)
        }
    }
    if(batch){
        if(!transformBox&&!styleBox&&!lensBox)root.append(span(tr('没有可一起编辑的属性','No shared editable properties'),'batch-note muted'))
        batch.arrange(root,group)
        root.append(btn('Check',tr('结束多选 · Esc','End multi-select · Esc'),clearPick,tr('仅保留 ','Keep only ')+name,'batch-clear solid'))
        return
    }
    bindings(root,name,group)
    if(!demo)prefab(root,name)
    const props=group(root,'Box',tr('实体信息','Entity info'))
    const parent=scene.handles.get(n.parent)?.name||'—'
    if(linked(scene,name))pair(props,tr('父实体','Parent'),parent)
    else{
        const row=el('div','row info-pair')
        row.append(span(tr('父实体','Parent'),'muted'),btn('ListTree',tr('更改父实体','Change parent'),()=>act.chooseParent(name),parent,'tiny parent',13))
        props.append(row)
    }
    pair(props,tr('场景编号','Scene ID'),'#'+n.handle)
    if(canUnwrap(name))props.append(btn('Folders',tr('解组 · Ctrl Shift G','Ungroup · Ctrl Shift G'),()=>ungroup(name),tr('解组','Ungroup'),'solid',14))
    const material=n.properties.material
    if(material)props.append(btn('SwatchBook',tr('定位材质','Locate material'),()=>act.select(material),material,'solid',14))
    if(!demo)props.append(btn('Boxes',tr('发布为预制体','Publish as prefab'),()=>publish(name),tr('发布为预制体','Publish as prefab'),'solid',14))
}
export function properties(root) {
    const n=object(S.selected)
    const model=S.scene.model
    if(!n||n.name==='Game'){
        heading(root,'Box',base(S.scene.path),tr('TML 场景','TML scene'))
        const info=group(root,'Activity',tr('场景统计','Scene statistics'))
        pair(info,tr('声明','Declarations'),model.declarations);pair(info,tr('三角形','Triangles'),model.triangles.toLocaleString())
        pair(info,tr('灯光','Lights'),model.lights);pair(info,tr('材质','Material'),model.materials)
        info.append(btn('Plus',tr('添加实体','Add entity'),()=>entityMenu(info.lastChild,'Game'),tr('添加实体','Add entity'),'solid'))
        actions(root)
        if(n)bind(n,root)
        return
    }
    if(many()){
        heading(root,'Boxes',tr('已选 ','Selected ')+selected().length+tr(' 个实体',' entities'),tr('主实体 · ','Primary · ')+n.name,batchMenu)
        batchToolbar(root)
        materialLink(root,S.scene,n.name)
        objectFields(root,n,shared())
        actions(root);bind(n,root)
        return
    }
    const type=n.properties.type||n.kind
    heading(root,entities[type]||'Box',n.name,type+'  ·  #'+n.handle,a=>nodeMenu(a,n.name))
    materialLink(root,S.scene,n.name)
    imageLinks(root,n.name,group)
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
