import {tr,act,state as S,el,span,btn,dir,base,textOf,toast,icon} from './core.js'
import {panel,confirm} from './dialogs.js'
import {propose} from './changes.js'
import {selected} from './selection.js'
import {linked} from './structure.js'
import {createMaterial,valuesFor} from './surface-files.js'
import {linkedPath} from './surface-asset.js'
import {createList,footer} from './surface-list.js'
import {createPreview} from './surface-preview.js'
import {surfaceFields} from './surface-fields.js'
import {materials,targets,imported,modelSlots,fresh,same,surfaceSource,shared} from './surface-data.js'
import {surfacePlan} from './surface-params.js'
import {toHex} from './surface-library.js'

function build(view){
    const wrap=el('div','mat-wrap stack fill')
    const nav=el('div','row mat-nav'),body=el('div','mat-body fill')
    const list=el('div','mat-library stack'),center=el('div','mat-center stack'),tools=el('div','mat-options scroller')
    const title=span('','truncate mat-active')
    const objects=targets(view,selected(view))
    const models=objects.filter(name=>imported(view.entries.get(name)))
    const slots=modelSlots(view,models)
    const ids=new Set(models.map(n=>view.entries.get(n).values.material_slot))
    const slot=ids.size===1&&slots.some(([id])=>ids.has(id))?[...ids][0]:null
    const v={view,objects,models,slots,slot,source:'',props:{},colors:new Map(),opened:new Map(),mode:'edit',
        choose,replace,patch,commit,draw,
        restoreInputs:()=>restore(0),
        entry:()=>view.entries.get(v.source),changed:()=>!same(v.props,v.history[0]),
        set:data=>{patch(data);commit()},
        plan:()=>surfacePlan(v),sourceText:()=>surfaceSource(view,v.plan())}
    const pages=[['library','SwatchBook',tr('材质','Material')],['center','ScanEye',tr('预览','Preview')],['options','SlidersHorizontal',tr('参数','Parameters')]]
        .map(([key,glyph,label])=>{
            const b=btn(glyph,label,()=>page(key),label,'mat-page',14)
            b.dataset.page=key
            return b
        })
    function page(key){
        for(const b of pages)b.setAttribute('aria-pressed',b.dataset.page===key)
        body.dataset.page=key
    }
    const undo=btn('Undo2',tr('撤销参数','Undo parameters'),()=>restore(-1)),redo=btn('Redo2',tr('重做参数','Redo parameters'),()=>restore(1))
    const reset=btn('RotateCcw',tr('还原材质','Restore material'),()=>replace(structuredClone(v.history[0])),tr('还原','Restore'),'mat-reset',14)
    const archive=btn('Save',tr('另存为材质文件','Save as material file'),()=>wrap.closest('dialog').close('export'),tr('另存为资源','Save as asset'),'mat-archive',14)
    const open=btn('FileJson',tr('编辑源材质文件','Edit source material'),()=>wrap.closest('dialog').close('open'),tr('编辑源文件','Edit source file'),'mat-archive',14)
    nav.append(...pages,title,span('','fill'),open,archive,undo,redo,reset)
    const pending=el('div','mat-switch row')
    pending.hidden=true
    wrap.append(nav,pending,body)
    body.append(list,center,tools)
    const refreshList=createList(v,list)
    const footerView=footer(v,wrap)
    v.preview=createPreview(v,center)
    function choose(source,discard=false){
        if(v.history&&!discard){
            if(v.source===source){page('center');return}
            if(v.changed()){
                pending.replaceChildren(span(tr('切换会丢弃当前参数更改','Switching will discard parameter changes'),'fill'),
                    btn(null,tr('继续编辑','Keep editing'),()=>{pending.hidden=true},tr('继续编辑','Keep editing'),'solid'),
                    btn(null,tr('放弃并切换','Discard and switch'),()=>choose(source,true),tr('放弃并切换','Discard and switch'),'danger'))
                pending.hidden=false
                return
            }
        }
        pending.hidden=true
        const entity=view.entries.get(source)
        const props=source?structuredClone(valuesFor(view,entity,v)):{color:[.62,.59,.54],roughness:.42}
        v.source=source
        v.external=linkedPath(view,entity)
        open.hidden=!v.external
        v.name=fresh(view,source?source+'Copy':models.length===1?models[0]+'Finish':'Surface')
        v.mode=entity?.values.material_params?'override':v.external?(objects.length?'bind':'new'):
            source?'edit':objects.length?'variant':'new'
        v.props=props
        v.history=[structuredClone(v.props)]
        v.at=0
        tools.scrollTop=0
        refreshList();footerView.rebuild()
        page('center')
        draw(true)
    }
    function patch(data){
        for(const [key,value] of Object.entries(data)){
            if(value===undefined)delete v.props[key]
            else v.props[key]=value
        }
        v.preview.schedule()
    }
    function replace(data){v.props=data;commit()}
    function commit(){
        if(!same(v.props,v.history[v.at])){
            v.history.splice(v.at+1)
            v.history.push(structuredClone(v.props))
            if(v.history.length>81)v.history.splice(1,1)
            v.at=v.history.length-1
        }
        draw()
    }
    function restore(by){
        if(!v.history[v.at+by])return
        v.at+=by
        v.props=structuredClone(v.history[v.at])
        draw()
    }
    function draw(now=false){
        undo.disabled=v.at===0
        redo.disabled=v.at===v.history.length-1
        reset.disabled=!v.changed()
        title.textContent=(v.source||tr('新材质','New material'))+(v.changed()?'  •':'')
        title.title=v.source
        const focus=tools.contains(document.activeElement)?document.activeElement.id:''
        surfaceFields(tools,v);footerView.update()
        if(focus)document.getElementById(focus)?.focus({preventScroll:true})
        v.preview.updateSamples();v.preview.schedule(now)
    }
    wrap.onkeydown=e=>{
        if(!(e.ctrlKey||e.metaKey)||e.target.closest('input,select')||e.isComposing)return
        if(e.code==='KeyZ'||e.code==='KeyY'){
            e.preventDefault()
            restore(e.code==='KeyY'||e.shiftKey?1:-1)
        }
    }
    const current=view.entries.get(S.selected)
    const available=materials(view).filter(n=>!linked(view,n.name))
    const reference=current?.values.material
    const selectedName=reference||current?.name
    const choice=available.find(n=>n.name===selectedName)?.name||
        (models.includes(selectedName)?'':objects.includes(selectedName)?selectedName:available[0]?.name)
    choose(choice||'')
    return {v,wrap}
}

export async function openSurfaces(){
    const path=S.tab?.kind==='scene'?S.tab.path:S.scene?.path||[...S.files.values()].find(f=>f.kind==='scene')?.path
    if(!path)throw Error(tr('请先新建或打开一个关卡','Create or open a level first'))
    if(S.tab?.path!==path||S.tab.mode==='source')await act.open(path,'visual')
    const t=S.tab
    if(!t?.editable||t.path!==path)throw Error(tr('请打开可编辑的关卡','Open an editable level'))
    if(!await act.flushScene([t]))return
    if(S.tab!==t)return
    if(S.scene?.path!==path||textOf(t)!==S.scene.input||S.scene.stale){
        if(!await act.ensureScene(t,{force:true}))throw Error(tr('请先修正场景问题','Fix scene errors first'))
    }
    if(S.tab!==t||S.scene?.path!==path||textOf(t)!==S.scene.input)return
    const view=S.scene
    const {v,wrap}=build(view)
    const heading=tr('材质编辑器 · ','Material editor · ')+base(path)
    const valid=()=>S.tab===t&&S.scene===view&&textOf(t)===view.input&&!t.fields?.size
    try{
        while(valid()){
            const answer=await panel(heading,wrap,[],'surface-panel')
            if(answer==='export'){
                v.preview.stop()
                try{
                    if(await createMaterial(dir(path),path,v.props,v.source||v.name||'Finish'))return
                }catch(error){toast(error.message,'error')}
                v.preview.schedule()
                continue
            }
            if(answer==='open'&&v.external){
                if(!v.changed()||await confirm(tr('打开源文件','Open source file'),tr('放弃这次参数修改并打开源文件？','Discard parameter changes and open the source?'),tr('打开','Open'),true))
                    return act.open(v.external,'visual')
                continue
            }
            if(answer!=='apply'){
                if(!v.changed()||await confirm(tr('放弃材质草稿','Discard material draft'),tr('当前参数尚未写入关卡。放弃这次修改？','Changes have not been written to the level. Discard them?'),tr('放弃','Discard'),true))return
                continue
            }
            if(!valid())break
            v.preview.stop()
            const plan=v.plan()
            const pick=plan.mode==='new'?plan.name:['edit','override'].includes(plan.mode)?plan.source:v.objects
            if(await propose(scene=>{
                if(scene!==view||scene.text!==view.input)throw Error(tr('场景已更改，请重新打开材质编辑器','Scene changed. Reopen the material editor.'))
                return surfaceSource(scene,plan)
            },pick)){
                toast(tr('材质已写入关卡草稿 · Ctrl Z 可撤销','Updated the level draft · Ctrl Z to undo'))
                return
            }
            v.preview.schedule()
        }
        throw Error(tr('关卡已更改，请检查最新场景后重试','Level changed. Review the scene and try again.'))
    }finally{v.preview.dispose()}
}
export function materialLink(root,view,name){
    const item=view.entries.get(name)
    if((!shared(item)||linked(view,name))&&!targets(view,selected(view)).length)return
    const material=view.entries.get(item?.values.material)||item
    const button=btn('SwatchBook',tr('材质编辑器','Material editor'),openSurfaces,tr('材质编辑器','Material editor'),'mat-launch solid',15)
    if(material?.values.material_file){
        const path=linkedPath(view,material)
        root.append(btn('SwatchBook',tr('编辑源材质文件','Edit source material'),()=>act.open(path,'visual'),base(path),'mat-launch solid',15),
            btn('SlidersHorizontal',tr('调整材质绑定','Edit material binding'),openSurfaces,tr('调整材质绑定','Edit material binding'),'mat-launch',14))
        return
    }
    const chip=el('i','mat-chip')
    chip.hidden=imported(material)
    if(!chip.hidden)chip.style.backgroundColor=toHex(material?.values.color||[.6,.6,.6])
    button.append(el('i','fill'),chip,span(item?.values.material||(imported(item)?tr('模型原材质','Model material'):name),'truncate small'),icon('ChevronRight',13))
    root.append(button)
}
