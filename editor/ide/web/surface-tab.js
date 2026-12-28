import {act,state as S,base,btn,el,span,icon,blank,toast,textOf,on,debounce} from './core.js'
import {change} from './editor.js'
import {isolateHistory} from './vendor.js'
import {readAsset,encodeAsset,suffix} from './surface-asset.js'
import {useMaterial,usage} from './surface-files.js'
import {createPreview} from './surface-preview.js'
import {surfaceFields} from './surface-fields.js'
import {same,targets} from './surface-data.js'
import {selected} from './selection.js'

export function showMaterial(tab,host){
    const root=el('div','mat-file surface-panel stack')
    const bar=el('div','mat-file-tools row')
    const center=el('div','mat-center fill stack')
    const invalid=el('div','fill stack mat-unavailable')
    const edit=btn('SlidersHorizontal','材质参数',()=>{S.asset=null;act.inspect('auto',true)},'参数','mat-file-edit',15)
    const declare=btn('Plus','在当前关卡声明或定位材质',()=>useMaterial(tab.path,null,true),'加入关卡','solid',14)
    const attach=btn('Link','绑定选中物体',()=>useMaterial(tab.path),'绑定选中物体','primary',14)
    const selectedCount=span('','truncate muted small')
    const refs=btn('GitFork','查看材质引用',()=>act.references(tab.path),'','square',15)
    bar.append(icon('SwatchBook',16),span(base(tab.path),'truncate mono'),edit,el('i','fill'),selectedCount,refs,declare,attach)
    root.append(bar,center,invalid)
    host.replaceChildren(root)
    const v={view:{path:tab.path},name:base(tab.path).slice(0,-suffix.length),standalone:true,colors:new Map(),opened:new Map(),patch,commit,
        set:data=>{patch(data);commit()},replace:data=>{v.props=data;commit()},restoreInputs:refresh}
    const preview=v.preview=createPreview(v,center)
    const current=()=>tab.surface===v&&tab===S.tab&&root.isConnected
    const changed=debounce(refresh,120)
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
            if(textOf(tab)!==v.source)throw Error('材质源码已更新，已重新载入')
            if(!tab.editable)throw Error('材质只读')
            if(!same(readAsset(v.source,tab.path),v.props)){
                const text=encodeAsset(v.props,tab.path)
                change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'material',
                    annotations:isolateHistory.of('full')})
            }
        }catch(e){toast(e.message,'error')}
        refresh()
    }
    function refresh(){
        if(!current())return
        changed.cancel()
        v.source=textOf(tab)
        try{v.props=readAsset(v.source,tab.path)}
        catch(e){
            v.props=null;preview.stop()
            const hint=blank('CircleAlert','无法读取材质',e.message)
            hint.append(btn('CodeXml','修复材质源码',()=>act.open(tab.path,'source'),'查看源码','solid',14))
            invalid.replaceChildren(hint);invalid.hidden=false
            center.hidden=bar.hidden=true
            act.drawInspector();return
        }
        invalid.hidden=true;center.hidden=bar.hidden=false
        const names=selected(S.scene)
        attach.disabled=!names.length||targets(S.scene,names).length!==names.length
        declare.disabled=!S.scene
        selectedCount.textContent=S.scene?base(S.scene.path)+' · 已选 '+names.length:'未打开关卡'
        selectedCount.title=names.join('、')
        preview.updateSamples();preview.schedule()
        S.asset=null;act.inspect()
    }
    tab.surface=Object.assign(v,{changed})
    refresh()
    return ()=>{
        changed.cancel();preview.dispose()
        if(tab.surface===v)delete tab.surface
    }
}

export function materialInspector(root,tab,heading,edges){
    const host=el('div','mat-file-inspector surface-panel')
    const count=usage(tab.path).length
    heading(root,'SwatchBook',base(tab.path),'材质文件'+(S.scene?' · 当前关卡引用 '+count+' 次':''))
    root.append(host)
    surfaceFields(host,tab.surface)
    edges(root,tab.path)
}
on('change',tab=>tab.surface?.changed())
