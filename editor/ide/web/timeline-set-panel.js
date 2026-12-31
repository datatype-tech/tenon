import {tr,el,input,span,$,btn} from './core.js'
import {panel} from './dialogs.js'
import {savedAsset} from './surface-files.js'
import {collections,members,updateCollection} from './timeline-collections.js'
import {target,authoredSurface,availableProperties,reserveChannel} from './timeline-properties.js'

/** Offer only channels with the same name, shape and free axes on every member. */
export function commonFields(view,items,choices){
    const entries=new Map(view.nodes.map(n=>[n.name,n]))
    let fields
    for(const name of items){
        const entry=entries.get(name)
        if(!entry)return []
        const options=choices(entry,authoredSurface(view,entry,savedAsset))
        if(!fields)fields=options
        else{
            const keys=new Set(options.map(([key])=>key))
            fields=fields.filter(([key])=>keys.has(key))
        }
        if(!fields.length)break
    }
    return fields||[]
}

function validateMembers(view,draft,key){
    const sets=collections(draft.collections)
    const owners=new Map(view.nodes.map(n=>[n.name,target(n)]))
    const items=sets.get(key),seen=new Set(),occupied=new Set()
    for(const name of items){
        const owner=owners.get(name)
        if(!owner||seen.has(owner))throw Error(tr('材质缺失或被重复引用 · ','Missing or repeated material · ')+name)
        seen.add(owner)
    }
    const choices=availableProperties(view.nodes,[],draft.variants)
    const fields=new Set(commonFields(view,items,choices).map(([field])=>field))
    if(!fields.size)throw Error(tr('成员正在切换材质，或没有共同属性','Members switch materials or share no properties'))
    for(const [who,field] of draft.properties||[]){
        if(who===key&&!fields.has(field))throw Error(tr('成员不支持 · ','Unsupported member property · ')+field)
        for(const name of members(sets,who)){
            if(!reserveChannel(occupied,owners.get(name)||name,field))
                throw Error(tr('属性已被使用 · ','Property already used · ')+name+' · '+field)
        }
    }
}

/** Only list the declaration for shared slots. Retain authored aliases when editing a set. */
function entries(view,chosen){
    const rows=new Map(),counts=new Map()
    for(const node of view.nodes){
        const owner=target(node)
        if(!owner||node.values.type==='light')continue
        if(owner!==node.name)counts.set(owner,(counts.get(owner)||0)+1)
        if(chosen.has(node.name)||
            (owner===node.name&&!['sun','point','spot','rect'].includes(node.values.type)))rows.set(node.name,node)
    }
    for(const name of chosen)if(!rows.has(name))rows.set(name,null)
    return [...rows].map(([name,entry])=>[name,entry,counts.get(name)||0])
}

function swatch(entry){
    const chip=el('div','set-chip')
    const rgb=entry?.values.color
    if(Array.isArray(rgb)&&rgb.length===3&&rgb.every(Number.isFinite)){
        const css=rgb.map(x=>Math.round(Math.min(1,Math.max(0,x))**(1/2.2)*255))
        chip.style.setProperty('--sample','rgb('+css.join(',')+')')
    }
    return chip
}

export async function collectionPanel(view,create){
    if(!view.nodes?.length)throw Error(tr('请等待关卡载入','Wait for the level to load'))
    const data=view.data,sets=data.collections||[]
    const body=el('div','stack set-body')
    const header=el('div','row'),select=el('select','fill'),name=input(tr('集合名称','Collection name'))
    name.maxLength=64
    select.setAttribute('aria-label',tr('当前集合','Current collection'))
    for(const [id] of sets)select.add(new Option('@'+id,id))
    select.add(new Option(tr('新建集合','New collection'),''))
    const add=btn('Plus',tr('新建集合','New collection'),()=>{select.value='';load()})
    const search=input(tr('筛选材质','Filter materials'),'','search'),count=span('','set-count')
    const row=el('div','row'),grid=el('div','set-grid scroller'),note=el('div','set-note')
    note.setAttribute('aria-live','polite')
    header.append(select,add);row.append(search,count)
    body.append(header,name,row,grid,note)
    const buttons=[['remove',tr('删除','Delete'),'danger'],['',tr('取消','Cancel'),''],
        ['save',tr('保存集合','Save collection')]]
    const answer=panel(tr('材质集合','Material collections'),body,buttons,'cut-sets')
    const save=$('modal').querySelector('[data-answer=save]'),remove=$('modal').querySelector('[data-answer=remove]')
    let chosen,before
    function check(){
        count.textContent=tr('已选 ','Selected ')+chosen.size
        save.disabled=true
        note.classList.remove('invalid')
        try{
            if(!chosen.size)throw Error(tr('选择至少一个材质，共享一条属性曲线','Select materials to share a property curve'))
            const draft=structuredClone(data)
            updateCollection(draft,before,name.value.trim(),[...chosen])
            validateMembers(view,draft,'@'+name.value.trim())
            note.textContent=tr('新轨道沿用首个材质的初始值 · ','New tracks start from the first material · ')+[...chosen][0]
            save.disabled=false
        }catch(e){
            note.textContent=e.message
            note.classList.toggle('invalid',!!chosen.size)
        }
    }
    function render(){
        grid.replaceChildren()
        const filter=search.value.trim().toLowerCase()
        for(const [id,entry,uses] of entries(view,chosen)){
            if(!id.toLowerCase().includes(filter))continue
            const label=el('label','row'),box=input(id,'','checkbox')
            box.checked=chosen.has(id);box.value=id
            box.onchange=()=>{if(box.checked)chosen.add(id);else chosen.delete(id);check()}
            const detail=uses?'× '+uses:entry?'':tr('缺失','Absent')
            label.append(box,swatch(entry),span(id,'fill truncate'),span(detail,'muted small'))
            grid.append(label)
        }
        if(!grid.childElementCount)grid.append(span(tr('没有匹配的材质','No matching materials'),'muted'))
    }
    function load(){
        before=select.value
        chosen=new Set(sets.find(([id])=>id===before)?.[1])
        let id='Palette',i=2
        while(sets.some(([name])=>name===id))id='Palette'+i++
        name.value=before||id
        remove.hidden=!before
        remove.disabled=(data.properties||[]).some(row=>row[0]==='@'+before)
        remove.title=remove.disabled?tr('先删除集合的属性轨道','Remove the collection tracks first'):''
        search.value=''
        render();check()
        name.focus();name.select()
    }
    select.onchange=load;search.oninput=render;name.oninput=check
    load()
    const action=await answer
    if(!action)return
    const id=action==='remove'?null:name.value.trim()
    view.apply(g=>{updateCollection(g,before,id,[...chosen]);return view.tab.cutPick})
    if(id&&!before)create('@'+id)
}
