import {tr,el,span,btn,icon,input} from './core.js'
import {linked} from './structure.js'
import {materials,users,defaults,shared,imported} from './surface-data.js'
import {toHex} from './surface-library.js'

function selectLine(item,sharedTitle,v){
    const name=item.name,locked=linked(v.view,name)
    const count=shared(item)?users(v.view,name).length:tr('局部','Local')
    const b=btn(null,name,()=>v.choose(name),'','mat-item row')
    const chip=el('i','mat-chip')
    chip.style.backgroundColor=toHex(item.values.color||defaults.color)
    b.dataset.surface=name
    b.append(chip,span(name,'fill truncate'),locked?icon('Lock',13):span(String(count),'small muted'))
    if(locked){b.disabled=true;b.title=tr('请先解除预制体关联 · ','Unlink prefab first · ')+name}
    if(item.values.material_file){
        chip.replaceWith(icon('FileJson',14));b.title=name+' · '+item.values.material_file
    }
    if(sharedTitle)b.setAttribute('aria-label',tr('关卡材质 ','Level materials ')+name)
    return b
}
export function createList(v,host){
    const search=input(tr('查找材质','Find material'))
    const add=btn('Plus',tr('新建共享材质','New shared material'),()=>v.choose(''))
    const bar=el('div','row mat-list-tools')
    bar.append(search,add)
    const list=el('div','scroller stack fill mat-list')
    const rows=[]
    const fav=v.objects.map(n=>v.view.entries.get(n)).filter(n=>!imported(n)&&!n.values.material)
    function group(label,items,sharedTitle=false){
        const head=el('div','row mat-list-heading')
        head.append(span(label,'fill'),span(items.length,'mono'))
        list.append(head)
        for(const n of items){
            const b=selectLine(n,sharedTitle,v)
            rows.push(b);list.append(b)
        }
    }
    if(fav.length)group(tr('选中物体','Selection'),fav)
    group(tr('共享材质','Shared material'),materials(v.view),true)
    const blank=btn('Plus',tr('从空白材质开始','Start with a blank material'),()=>v.choose(''),tr('新建材质','New material'),'mat-add solid',14)
    const used=el('div','mat-users stack')
    list.append(blank)
    host.append(bar,list,used)
    search.oninput=()=>{
        for(const row of rows)row.hidden=!row.dataset.surface.toLowerCase().includes(search.value.trim().toLowerCase())
    }
    return ()=>{
        for(const row of rows)row.setAttribute('aria-pressed',row.dataset.surface===v.source)
        blank.setAttribute('aria-pressed',!v.source)
        const refs=v.source?users(v.view,v.source):[]
        const head=el('div','row')
        head.append(icon('Link',14),span(tr('使用此材质','Use material'),'fill'),span(refs.length,'mono muted'))
        const items=el('div','mat-user-list scroller')
        for(const name of refs)items.append(span(name,'truncate'))
        if(!refs.length)items.append(span(v.source&&!shared(v.entry())?tr('仅当前物体','Selected object only'):tr('暂无引用','No references'),'muted small'))
        used.replaceChildren(head,items)
    }
}
const labels={instance:tr('新建关联实例','Create instance'),override:tr('编辑实例参数','Edit instance'),edit:tr('编辑原材质','Edit original'),bind:tr('绑定选中物体','Bind to selected object'),new:tr('另存为共享材质','Save as shared'),
    variant:tr('新建并绑定','Create and bind'),inline:tr('转为独立材质','Make local'),original:tr('还原模型材质','Restore model material')}
export function footer(v,host){
    const mode=el('select'),name=input(tr('新材质名称','New material name'))
    mode.id='mat-action';mode.setAttribute('aria-label',tr('材质操作','Material action'))
    name.id='mat-name';name.spellcheck=false;name.maxLength=96
    const info=span('','mat-effect small fill'),bar=el('div','mat-action row')
    const slot=el('select')
    slot.id='mat-slot';slot.setAttribute('aria-label',tr('模型材质槽','Model material slot'))
    slot.append(new Option(tr('模型全部材质槽','All material slots'),''))
    for(const [id,parts] of v.slots){
        const title=parts.length+tr(' 个部件 · ',' parts · ')+parts.join('、')
        const option=new Option(tr('槽 ','Slot ')+id+' · '+parts[0]+(parts.length>1?tr(' 等 ',' and ')+parts.length+tr(' 个',' total'):''),id)
        option.title=title
        slot.append(option)
    }
    slot.value=v.slot??''
    slot.onchange=()=>{
        v.slot=slot.value===''?null:Number(slot.value)
        update()
        if(v.preview.world())v.preview.schedule()
    }
    const apply=btn('Check',tr('应用到关卡','Apply to level'),()=>$close('apply'),tr('应用到关卡','Apply to level'),'primary',15)
    const cancel=btn(null,tr('取消','Cancel'),()=>$close(''),tr('取消','Cancel'),'solid')
    const $close=value=>host.closest('dialog').close(value)
    bar.append(mode,name,slot,info,cancel,apply)
    host.append(bar)
    mode.onchange=()=>{
        v.mode=mode.value
        v.draw()
        if(!name.hidden)name.select()
    }
    name.oninput=()=>{
        v.name=name.value;update()
        if(v.preview.world())v.preview.schedule()
    }
    function update(){
        const action=v.mode
        name.hidden=!['new','variant','instance'].includes(action)
        slot.hidden=!v.models.length||!['bind','variant','instance'].includes(action)
        const editing=['edit','bind','override'].includes(action)
        const active=editing&&shared(v.entry())?users(v.view,v.source):[]
        const affected=new Set([...(editing?active:[]),...(!['edit','new','override'].includes(action)?v.objects:[])])
        let result=action==='original'?tr('移除 ','Remove ')+v.models.length+tr(' 个模型的材质覆盖，保留原文件',' model overrides. Original files stay intact'):
            action==='new'?tr('在关卡开头声明，不绑定物体','Declare at the start of the level without binding'):
            action==='edit'&&!shared(v.entry())?tr('仅修改 ','Edit only ')+v.source:
            action==='inline'?tr('复制到 ','Copy to ')+v.objects.length+tr(' 个物体，解除共享',' objects and unlink'):
            tr('影响 ','Affects ')+affected.size+tr(' 个物体',' objects')+(active.length?tr('，原有引用 ',', existing references ')+active.length+tr(' 个',' total'):'')
        const skipped=v.view.selection?.size-v.objects.length
        if(skipped>0&&!['edit','new','override'].includes(action))result+=tr('，跳过 ',', skipping ')+skipped+tr(' 个不支持的实体',' unsupported entities')
        let problem=''
        try{v.sourceText()}catch(e){problem=e.message}
        if(action==='original'&&v.changed())problem=tr('还原模型前，请先撤销或还原材质草稿','Undo or revert the material draft before restoring the model')
        if(v.external&&action==='bind'&&v.changed())problem=tr('共享文件有草稿修改，请新建并绑定，或编辑源文件','The shared file has edits. Choose Create and bind or edit the source')
        apply.disabled=!!problem||['edit','override'].includes(action)&&!v.changed()
        info.classList.toggle('error',!!problem)
        info.title=info.textContent=problem||result
    }
    function rebuild(){
        const options=['new']
        if(v.external)options.unshift('instance','override')
        if(v.source&&!v.external)options.unshift('edit')
        if(v.objects.length){
            options.push('variant')
            if(shared(v.entry()))options.push('bind')
            if(!v.models.length&&(v.objects.length>1||shared(v.entry())||!v.source))options.push('inline')
            if(v.models.length===v.objects.length&&v.models.some(n=>v.view.entries.get(n).values.material))options.push('original')
        }
        mode.replaceChildren(...options.map(id=>new Option(id==='new'&&!v.source?tr('新建共享材质','New shared material'):labels[id],id)))
        mode.value=v.mode;name.value=v.name;update()
    }
    return {rebuild,update}
}
