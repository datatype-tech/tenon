import {tr,el,span,btn,guard,state as S,act} from './core.js'
import {linked,splice} from './structure.js'
import {propose} from './changes.js'
import {materials,shared,patchProperties} from './surface-data.js'
import {valuesFor} from './surface-files.js'
import {textureFields,sourceKey,hasImage} from './logic-surface.js'

/** Inspect authored maps from the level or its saved parent assets, including streamed donors. */
function candidates(view,owner){
    const result=new Map()
    for(const source of materials(view)){
        if(source===owner)continue
        try{
            result.set(source.name,valuesFor(view,source))
        }catch{
            /** An incomplete asset is reported in Problems. Leave other choices available. */
        }
    }
    return result
}

/** Commit a single reference through the viewport's validation and undo transaction. */
async function choose(view,name,slot,value){
    const key=sourceKey(slot)
    return propose(current=>{
        const target=current.entries.get(name),source=current.entries.get(value)
        if(current.path!==view.path||!shared(target)||linked(current,name))
            throw Error(tr('请重新选择目标材质','Select the target material again'))
        if(value&&(!shared(source)||source===target||!hasImage(valuesFor(current,source),slot)))
            throw Error(tr('来源材质缺少原始贴图','The source material has no original map in this slot'))
        const chars=Array.from(current.text),edits=[]
        patchProperties(chars,target,value?{[key]:value}:{},edits,[key])
        return splice(chars,edits)
    },name)
}

/** Offer just the slots with an eligible source or an existing connection. */
export function imageLinks(root,name,group){
    const view=S.scene,owner=view.entries.get(name)
    if(!shared(owner)||linked(view,name)||!S.tab?.editable)return
    const donors=candidates(view,owner)
    let box
    for(const [slot,title] of textureFields){
        const key=sourceKey(slot),current=owner.values[key]||''
        const eligible=[...donors].filter(([,props])=>hasImage(props,slot))
        if(!eligible.length&&!current)continue
        box??=group(root,'Image',tr('贴图来源','Map sources'))
        const line=el('div','field')
        const label=span(title,'truncate')
        label.title=title
        const select=el('select')
        select.id='source-'+slot
        select.setAttribute('aria-label',title)
        select.add(new Option(tr('材质自身','This material'),''))
        for(const [id] of eligible)select.add(new Option(id,id))
        if(current&&!eligible.some(([id])=>id===current))select.add(new Option('! '+current,current))
        select.value=current
        select.onchange=guard(async()=>{
            select.disabled=true
            try{
                if(!await choose(view,name,slot,select.value))select.value=current
            }catch(error){
                select.value=current
                throw error
            }finally{select.disabled=false}
        })
        line.append(label,select)
        if(current)line.append(btn('Crosshair',tr('定位来源','Locate source'),()=>act.select(current)))
        box.append(line)
    }
    if(box)box.append(span(tr('使用来源材质的原始贴图。','Uses the original map of the source material.'),'small muted'))
}
