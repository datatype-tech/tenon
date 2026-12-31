import {tr,act,state as S,base,btn,el,span,icon,blank,toast,textOf,on} from './core.js'
import {change} from './editor.js'
import {isolateHistory} from './vendor.js'
import {readAsset,encodeAsset,suffix} from './surface-asset.js'
import {useMaterial,usage,deriveMaterial,savedText} from './surface-files.js'
import {createPreview} from './surface-preview.js'
import {surfaceFields} from './surface-fields.js'
import {same,targets} from './surface-data.js'
import {selected} from './selection.js'

export function showMaterial(tab,host){
    const root=el('div','mat-file surface-panel stack')
    const bar=el('div','mat-file-tools row')
    const center=el('div','mat-center fill stack')
    const invalid=el('div','fill stack mat-unavailable')
    const edit=btn('SlidersHorizontal',tr('材质参数','Material properties'),()=>{S.asset=null;act.inspect('auto',true)},tr('参数','Parameters'),'mat-file-edit',15)
    const declare=btn('Plus',tr('在当前关卡声明或定位材质','Declare or locate material in this level'),()=>useMaterial(tab.path,null,true),tr('加入关卡','Add to level'),'solid',14)
    const attach=btn('Link',tr('绑定选中物体','Bind to selected object'),()=>useMaterial(tab.path),tr('绑定选中物体','Bind to selected object'),'primary',14)
    const selectedCount=span('','truncate muted small')
    const refs=btn('GitFork',tr('查看材质引用','Material references'),()=>act.references(tab.path),'','square',15)
    const graph=btn('GitFork',tr('材质节点图','Material graph'),async()=>{
        const {paintWindow}=await import('./paint-window.js')
        paintWindow(v,graph)
    },tr('节点图','Graph'),'mat-file-graph',14)
    bar.append(icon('SwatchBook',16),span(base(tab.path),'truncate mono'),edit,graph,el('i','fill'),selectedCount,refs,declare,attach)
    root.append(bar,center,invalid)
    host.replaceChildren(root)
    const v={view:{path:tab.path},name:base(tab.path).slice(0,-suffix.length),standalone:true,colors:new Map(),opened:new Map(),patch,commit,
        set:data=>{patch(data);commit()},replace:data=>{v.props=data;commit()},restoreInputs:refresh}
    const preview=v.preview=createPreview(v,center)
    const current=()=>tab.surface===v&&tab===S.tab&&root.isConnected
    /** Undo changes the text immediately. Align the visual controls before the next input.
     * A commit that refreshed its own source needs no second render.
     */
    function changed(){
        queueMicrotask(()=>{if(current()&&v.source!==textOf(tab))refresh()})
    }
    function patch(data){
        for(const [key,value] of Object.entries(data)){
            if(value===undefined)delete v.props[key]
            else v.props[key]=value
        }
        preview.schedule()
    }
    function commit(){
        if(!current())return
        try{
            if(textOf(tab)!==v.source)throw Error(tr('材质源码已更新，已重新载入','Material source reloaded'))
            if(!tab.editable)throw Error(tr('材质只读','Read-only material'))
            const latest={}
            const original=readAsset(v.source,tab.path,savedText,latest)
            if(!same(v.parent,latest.parent))throw Error(tr('父材质已更新，请重新调整参数','Parent material changed. Edit the refreshed values.'))
            if(!same(original,v.props)){
                const text=encodeAsset(v.props,tab.path,latest,savedText)
                change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'material',
                    annotations:isolateHistory.of('full')})
            }
        }catch(e){toast(e.message,'error')}
        refresh()
    }
    function refresh(){
        if(!current())return
        v.source=textOf(tab)
        try{
            const info={}
            v.props=readAsset(v.source,tab.path,savedText,info)
            v.parent=info.parent
            v.mode=info.parent?'override':'file'
            v.external=info.external
            v.ancestors=info.ancestors
        }
        catch(e){
            v.props=null;preview.stop()
            const hint=blank('CircleAlert',tr('无法读取材质','Cannot read material'),e.message)
            hint.append(btn('CodeXml',tr('修复材质源码','Repair material source'),()=>act.open(tab.path,'source'),tr('查看源码','View source'),'solid',14))
            invalid.replaceChildren(hint);invalid.hidden=false
            center.hidden=bar.hidden=true
            act.drawInspector();return
        }
        invalid.hidden=true;center.hidden=bar.hidden=false
        const names=selected(S.scene)
        graph.hidden=!!v.parent
        graph.disabled=!tab.editable||!!v.parent
        attach.disabled=!names.length||targets(S.scene,names).length!==names.length
        declare.disabled=!S.scene
        selectedCount.textContent=S.scene?base(S.scene.path)+tr(' · 已选 ',' · Selected ')+names.length:tr('未打开关卡','No level open')
        selectedCount.title=names.join('、')
        preview.updateSamples();preview.schedule()
        S.asset=null;act.inspect()
    }
    tab.surface=Object.assign(v,{changed})
    refresh()
    return ()=>{
        preview.dispose()
        if(tab.surface===v)delete tab.surface
    }
}

export function materialInspector(root,tab,heading,edges){
    const host=el('div','mat-file-inspector surface-panel')
    const count=usage(tab.path).length
    heading(root,'SwatchBook',base(tab.path),tr('材质文件','Material file')+(S.scene?tr(' · 当前关卡引用 ',' · Level references ')+count+tr(' 次',' times'):''))
    if(!tab.surface?.props)return
    const links=tab.surface.ancestors
    const tree=el('div','mat-lineage stack')
    const tools=el('div','row')
    const create=btn('GitFork',tr('以此材质创建实例','Create an instance of this material'),()=>deriveMaterial(tab),
        tr('派生实例','New instance'),'solid mat-derive',14)
    create.disabled=links.length>=8
    tools.append(create,el('i','fill'),span(tr('继承层级 ','Depth ')+links.length+'/8','muted small mono'))
    tree.append(tools)
    if(links.length){
        const parents=el('details','mat-ancestors')
        parents.open=!!tab.surface.expanded
        const view=tab.surface
        parents.ontoggle=()=>{if(parents.isConnected)view.expanded=parents.open}
        parents.append(el('summary'))
        parents.firstChild.textContent=tr('继承链','Parent materials')+' · '+links.length
        for(const path of links){
            const item=btn('Link',path,()=>act.open(path,'visual'),base(path),'mat-up',13)
            item.dataset.parent=path
            parents.append(item)
        }
        tree.append(parents)
    }
    root.append(tree,host)
    surfaceFields(host,tab.surface)
    edges(root,tab.path)
}
on('change',tab=>tab.surface?.changed())
