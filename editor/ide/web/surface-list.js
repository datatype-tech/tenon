import {el,span,btn,icon,input} from './core.js'
import {linked} from './structure.js'
import {materials,users,defaults,shared,imported} from './surface-data.js'
import {toHex} from './surface-library.js'

function selectLine(item,sharedTitle,v){
    const name=item.name,locked=linked(v.view,name)
    const count=shared(item)?users(v.view,name).length:'局部'
    const b=btn(null,name,()=>v.choose(name),'','mat-item row')
    const chip=el('i','mat-chip')
    chip.style.backgroundColor=toHex(item.values.color||defaults.color)
    b.dataset.surface=name
    b.append(chip,span(name,'fill truncate'),locked?icon('Lock',13):span(String(count),'small muted'))
    if(locked){b.disabled=true;b.title='请先解除预制体关联 · '+name}
    if(item.values.material_file){
        chip.replaceWith(icon('FileJson',14));b.title=name+' · '+item.values.material_file
    }
    if(sharedTitle)b.setAttribute('aria-label','关卡材质 '+name)
    return b
}
export function createList(v,host){
    const search=input('查找材质')
    const add=btn('Plus','新建共享材质',()=>v.choose(''))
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
    if(fav.length)group('选中物体',fav)
    group('共享材质',materials(v.view),true)
    const blank=btn('Plus','从空白材质开始',()=>v.choose(''),'新建材质','mat-add solid',14)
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
        head.append(icon('Link',14),span('使用此材质','fill'),span(refs.length,'mono muted'))
        const items=el('div','mat-user-list scroller')
        for(const name of refs)items.append(span(name,'truncate'))
        if(!refs.length)items.append(span(v.source&&!shared(v.entry())?'仅当前物体':'暂无引用','muted small'))
        used.replaceChildren(head,items)
    }
}
const labels={edit:'编辑原材质',bind:'绑定选中物体',new:'另存为共享材质',variant:'新建并绑定',inline:'转为独立材质',original:'还原模型材质'}
export function footer(v,host){
    const mode=el('select'),name=input('新材质名称')
    mode.id='mat-action';mode.setAttribute('aria-label','材质操作')
    name.id='mat-name';name.spellcheck=false;name.maxLength=96
    const info=span('','mat-effect small fill'),bar=el('div','mat-action row')
    const slot=el('select')
    slot.id='mat-slot';slot.setAttribute('aria-label','模型材质槽')
    slot.append(new Option('模型全部材质槽',''))
    for(const [id,parts] of v.slots){
        const title=parts.length+' 个部件 · '+parts.join('、')
        const option=new Option('槽 '+id+' · '+parts[0]+(parts.length>1?' 等 '+parts.length+' 个':''),id)
        option.title=title
        slot.append(option)
    }
    slot.value=v.slot??''
    slot.onchange=()=>{
        v.slot=slot.value===''?null:Number(slot.value)
        update()
        if(v.preview.world())v.preview.schedule()
    }
    const apply=btn('Check','应用到关卡',()=>$close('apply'),'应用到关卡','primary',15)
    const cancel=btn(null,'取消',()=>$close(''),'取消','solid')
    const $close=value=>host.closest('dialog').close(value)
    bar.append(mode,name,slot,info,cancel,apply)
    host.append(bar)
    mode.onchange=()=>{
        v.mode=mode.value;update()
        if(v.preview.world())v.preview.schedule()
        if(!name.hidden)name.select()
    }
    name.oninput=()=>{
        v.name=name.value;update()
        if(v.preview.world())v.preview.schedule()
    }
    function update(){
        const action=v.mode
        name.hidden=!['new','variant'].includes(action)
        slot.hidden=!v.models.length||!['bind','variant'].includes(action)
        const editing=action==='edit'||action==='bind'
        const active=editing&&shared(v.entry())?users(v.view,v.source):[]
        const affected=new Set([...(editing?active:[]),...(!['edit','new'].includes(action)?v.objects:[])])
        let result=action==='original'?'移除 '+v.models.length+' 个模型的材质覆盖，保留原文件':
            action==='new'?'在关卡开头声明，不绑定物体':
            action==='edit'&&!shared(v.entry())?'仅修改 '+v.source:
            action==='inline'?'复制到 '+v.objects.length+' 个物体，解除共享':
            '影响 '+affected.size+' 个物体'+(active.length?'，原有引用 '+active.length+' 个':'')
        const skipped=v.view.selection?.size-v.objects.length
        if(skipped>0&&!['edit','new'].includes(action))result+='，跳过 '+skipped+' 个不支持的实体'
        let problem=''
        try{v.sourceText()}catch(e){problem=e.message}
        if(action==='original'&&v.changed())problem='还原模型前，请先撤销或还原材质草稿'
        if(v.external&&action==='bind'&&v.changed())problem='共享文件有草稿修改，请新建并绑定，或编辑源文件'
        apply.disabled=!!problem||action==='edit'&&!v.changed()
        info.classList.toggle('error',!!problem)
        info.title=info.textContent=problem||result
    }
    function rebuild(){
        const options=['new']
        if(v.source&&!v.external)options.unshift('edit')
        if(v.objects.length){
            options.push('variant')
            if(shared(v.entry()))options.push('bind')
            if(!v.models.length&&(v.objects.length>1||shared(v.entry())||!v.source))options.push('inline')
            if(v.models.length===v.objects.length&&v.models.some(n=>v.view.entries.get(n).values.material))options.push('original')
        }
        mode.replaceChildren(...options.map(id=>new Option(id==='new'&&!v.source?'新建共享材质':labels[id],id)))
        mode.value=v.mode;name.value=v.name;update()
    }
    return {rebuild,update}
}
