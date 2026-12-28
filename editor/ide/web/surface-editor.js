import {act,state as S,el,span,btn,dir,base,textOf,toast,icon} from './core.js'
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
        choose,replace,patch,commit,
        restoreInputs:()=>restore(0),
        entry:()=>view.entries.get(v.source),changed:()=>!same(v.props,v.history[0]),
        set:data=>{patch(data);commit()},
        plan:()=>({objects,slot:v.slot,mode:v.mode,name:v.name,source:v.source,props:v.props}),sourceText:()=>surfaceSource(view,v.plan())}
    const pages=[['library','SwatchBook','材质'],['center','ScanEye','预览'],['options','SlidersHorizontal','参数']]
        .map(([key,glyph,label])=>{
            const b=btn(glyph,label,()=>page(key),label,'mat-page',14)
            b.dataset.page=key
            return b
        })
    function page(key){
        for(const b of pages)b.setAttribute('aria-pressed',b.dataset.page===key)
        body.dataset.page=key
    }
    const undo=btn('Undo2','撤销参数',()=>restore(-1)),redo=btn('Redo2','重做参数',()=>restore(1))
    const reset=btn('RotateCcw','还原材质',()=>replace(structuredClone(v.history[0])),'还原','mat-reset',14)
    const archive=btn('Save','另存为材质文件',()=>wrap.closest('dialog').close('export'),'另存为资源','mat-archive',14)
    const open=btn('FileJson','编辑源材质文件',()=>wrap.closest('dialog').close('open'),'编辑源文件','mat-archive',14)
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
                pending.replaceChildren(span('切换会丢弃当前参数更改','fill'),
                    btn(null,'继续编辑',()=>{pending.hidden=true},'继续编辑','solid'),
                    btn(null,'放弃并切换',()=>choose(source,true),'放弃并切换','danger'))
                pending.hidden=false
                return
            }
        }
        pending.hidden=true
        const entity=view.entries.get(source)
        const props=source?structuredClone(valuesFor(view,entity)):{color:[.62,.59,.54],roughness:.42}
        v.source=source
        v.external=linkedPath(view,entity)
        open.hidden=!v.external
        v.name=fresh(view,source?source+'Copy':models.length===1?models[0]+'Finish':'Surface')
        v.mode=v.external?(objects.length?'bind':'new'):source?'edit':objects.length?'variant':'new'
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
        title.textContent=(v.source||'新材质')+(v.changed()?'  •':'')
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
    if(!path)throw Error('请先新建或打开一个关卡')
    if(S.tab?.path!==path||S.tab.mode==='source')await act.open(path,'visual')
    const t=S.tab
    if(!t?.editable||t.path!==path)throw Error('请打开可编辑的关卡')
    if(!await act.flushScene([t]))return
    if(S.tab!==t)return
    if(S.scene?.path!==path||textOf(t)!==S.scene.input||S.scene.stale){
        if(!await act.ensureScene(t,{force:true}))throw Error('请先修正场景问题')
    }
    if(S.tab!==t||S.scene?.path!==path||textOf(t)!==S.scene.input)return
    const view=S.scene
    const {v,wrap}=build(view)
    const heading='材质编辑器 · '+base(path)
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
                if(!v.changed()||await confirm('打开源文件','放弃这次参数修改并打开源文件？','打开',true))
                    return act.open(v.external,'visual')
                continue
            }
            if(answer!=='apply'){
                if(!v.changed()||await confirm('放弃材质草稿','当前参数尚未写入关卡。放弃这次修改？','放弃',true))return
                continue
            }
            if(!valid())break
            v.preview.stop()
            const plan=v.plan()
            const pick=plan.mode==='new'?plan.name:plan.mode==='edit'?plan.source:v.objects
            if(await propose(scene=>{
                if(scene!==view||scene.text!==view.input)throw Error('场景已更改，请重新打开材质编辑器')
                return surfaceSource(scene,plan)
            },pick)){
                toast('材质已写入关卡草稿 · Ctrl Z 可撤销')
                return
            }
            v.preview.schedule()
        }
        throw Error('关卡已更改，请检查最新场景后重试')
    }finally{v.preview.dispose()}
}
export function materialLink(root,view,name){
    const item=view.entries.get(name)
    if((!shared(item)||linked(view,name))&&!targets(view,selected(view)).length)return
    const material=view.entries.get(item?.values.material)||item
    const button=btn('SwatchBook','材质编辑器',openSurfaces,'材质编辑器','mat-launch solid',15)
    if(material?.values.material_file){
        const path=linkedPath(view,material)
        root.append(btn('SwatchBook','编辑源材质文件',()=>act.open(path,'visual'),base(path),'mat-launch solid',15),
            btn('SlidersHorizontal','调整材质绑定',openSurfaces,'调整材质绑定','mat-launch',14))
        return
    }
    const chip=el('i','mat-chip')
    chip.hidden=imported(material)
    if(!chip.hidden)chip.style.backgroundColor=toHex(material?.values.color||[.6,.6,.6])
    button.append(el('i','fill'),chip,span(item?.values.material||(imported(item)?'模型原材质':name),'truncate small'),icon('ChevronRight',13))
    root.append(button)
}
