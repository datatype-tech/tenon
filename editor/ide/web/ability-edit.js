import {tr} from './project-language.js'
import {names,sources,buttons,kinds} from './ability-data.js'

export const sections={abilities:tr('技能','Abilities'),attributes:tr('属性','Attributes'),
    effects:tr('效果','Effects'),tags:tr('标签','Tags'),bindings:tr('绑定','Bindings')}
export const glyph={abilities:'Zap',attributes:'Activity',effects:'Sparkles',tags:'ListTree',bindings:'Box'}
export const channels={attribute:tr('属性值','Attribute'),tag:tr('标签','Tag'),cooldown:tr('冷却','Cooldown'),
    casting:tr('蓄力','Windup'),fired:tr('已释放','Committed'),stacks:tr('层数','Stacks'),remaining:tr('剩余时间','Remaining')}
const stems={attributes:'Attribute',tags:'Tag',effects:'Effect',abilities:'Ability'}

export function title(group,row){
    if(group==='tags')return row
    if(group==='bindings')return row.entity+'.'+row.field
    return row.id
}

/** A rename updates every in-file reference, including costs, gates and scene bindings. */
export function rename(d,group,index,name){
    const rows=d[group],old=title(group,rows[index])
    if(name===old)return
    if(names(d,group).includes(name))throw Error(tr('该名称已被使用','This name is already in use'))
    const update=ids=>ids.map(id=>id===old?name:id)
    if(group==='tags')rows[index]=name
    else rows[index].id=name
    for(const e of d.effects){
        if(group==='tags'&&e.tag===old)e.tag=name
        if(group==='attributes'&&e.attribute===old)e.attribute=name
    }
    for(const a of d.abilities){
        if(group==='attributes'&&a.resource===old)a.resource=name
        if(group==='effects')for(const k of ['effects','impacts'])if(a[k])a[k]=update(a[k])
        if(group==='tags')for(const k of ['block','require','targetBlock','targetRequire'])if(a[k])a[k]=update(a[k])
    }
    for(const b of d.bindings??[])if(sources[b.source]===group&&b.key===old)b.key=name
}

/** Supply consistent defaults for all dependent fields in the same undo transaction. */
export function insert(d,group){
    const rows=d[group]??=[]
    if(group==='bindings'){
        let n=1
        while(rows.some(r=>r.entity==='Target'+n&&r.field==='x'))n++
        rows.push({source:'attribute',key:d.attributes[0].id,entity:'Target'+n,field:kinds[0]})
        return rows.length-1
    }
    const available=new Set(names(d,group))
    let k=1
    while(available.has(stems[group]+k))k++
    const id=stems[group]+k
    if(group==='attributes')rows.push({id,max:100})
    if(group==='tags')rows.push(id)
    if(group==='effects')rows.push({id,attribute:d.attributes[0].id,amount:1})
    if(group==='abilities'){
        const button=buttons.find(b=>d.abilities.every(a=>a.button!==b))
        rows.push({id,...(button?{button}:{}),effects:[d.effects[0].id]})
    }
    return rows.length-1
}

export function remove(d,group,index){
    const rows=d[group]
    if(!['tags','bindings'].includes(group)&&rows.length===1)
        throw Error(tr('至少保留一条记录','Keep at least one record'))
    const id=title(group,rows[index])
    const bound=d.bindings?.some(b=>sources[b.source]===group&&b.key===id)
    const used=group==='attributes'?d.effects.some(e=>e.attribute===id)||d.abilities.some(a=>a.resource===id):
        group==='effects'?d.abilities.some(a=>a.effects.includes(id)||a.impacts?.includes(id)):
        group==='tags'&&(d.effects.some(e=>e.tag===id)||d.abilities.some(a=>['require','block','targetRequire','targetBlock'].some(k=>a[k]?.includes(id))))
    if(bound||used)throw Error(id+tr(' 仍在使用，请先移除引用',' is in use. Remove its references first.'))
    rows.splice(index,1)
    return Math.max(0,Math.min(index,rows.length-1))
}

export function shift(rows,index,amount){
    const target=index+amount
    if(target<0||target>=rows.length)return index
    const [row]=rows.splice(index,1)
    rows.splice(target,0,row)
    return target
}

export function toggle(row,key,id){
    const ids=row[key]??=[]
    const pos=ids.indexOf(id)
    if(pos>=0){
        ids.splice(pos,1)
        if(key==='impacts'&&!ids.length){
            delete row.targetRequire
            delete row.targetBlock
            delete row.maxTargets
        }
    }
    else{
        ids.push(id)
        const opposite=({block:'require',require:'block',targetBlock:'targetRequire',targetRequire:'targetBlock'})[key]
        if(opposite&&row[opposite])row[opposite]=row[opposite].filter(k=>k!==id)
    }
}
