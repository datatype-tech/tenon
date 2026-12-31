import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'

export const path='assets/tenon.abilities.json'
export const sources={attribute:'attributes',tag:'tags',cooldown:'abilities',casting:'abilities',fired:'abilities',
    stacks:'effects',remaining:'effects'}
export const names=(d,group)=>(d?.[group]??[]).map(r=>group==='tags'?r:r.id)
export const buttons=['fire','guard','dash','jump']
export const kinds=['x','y','z','visible']
const valid=k=>typeof k==='string'&&/^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/.test(k)
const finite=(n,max=1e6)=>Number.isFinite(n)&&Math.abs(n)<=max
const number=(n,min=-1e6,max=1e6)=>Number.isInteger(n)&&n>=min&&n<=max
const list=(items,min,max)=>Array.isArray(items)&&items.length>=min&&items.length<=max
function check(ok,zh,en,field=''){
    if(!ok)throw Error(tr(zh,en)+(field?' · '+field:''))
}
function fields(row,keys){
    const allowed=keys.split(' ')
    check(row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).every(k=>allowed.includes(k)),
        '未知字段或记录无效','Unknown field or invalid record',row?.id)
}
function distinct(rows,key){
    const seen=new Set()
    for(const item of rows){
        const name=key==='tags'?item:item?.id
        check(valid(name)&&!seen.has(name),'名称无效或重复','Invalid or duplicate name',key+' / '+name)
        seen.add(name)
    }
}
export function signal(field){
    if(typeof field!=='string')return null
    const parts=field.split('.'),[prefix,kind,key]=parts
    if(parts.length!==3||prefix!=='ability'||!Object.hasOwn(sources,kind)||!valid(key))return null
    return {kind,key}
}
export const available=(d,kind,key)=>Object.hasOwn(sources,kind)&&names(d,sources[kind]).includes(key)

function effect(d,row){
    fields(row,'id attribute amount duration period stacks policy tag cue')
    const {id,attribute='',amount=0,duration=0,period=0,stacks=1,policy='refresh',tag='',cue=''}=row
    check(number(duration,0,36000)&&number(period,0,duration),'持续帧数或周期无效','Invalid duration or period',id)
    check(number(stacks,1,16)&&['keep','refresh','deny'].includes(policy)&&
        (duration>0||tag===''&&stacks===1&&policy==='refresh'),'叠层规则无效','Invalid stacking policy',id)
    check((cue===''||valid(cue))&&(tag===''||d.tags?.includes(tag)),'提示或标签无效','Invalid cue or tag',id)
    check(number(amount)&&(attribute===''?amount===0&&period===0&&tag!=='':
        amount!==0&&available(d,'attribute',attribute)),'数值变化需要有效属性和非零值','Invalid attribute change',id)
}

function gate(d,row,needs,block){
    check(list(needs,0,8)&&list(block,0,8)&&[...needs,...block].every(k=>d.tags?.includes(k))&&
        new Set([...needs,...block]).size===needs.length+block.length,'标签缺失、重复或冲突','Missing, duplicate or conflicting tag',row.id)
}

function action(d,row,used){
    fields(row,'id button trigger windup cooldown resource cost require block effects cue impacts targetRequire targetBlock maxTargets')
    const {id,button='',trigger='press',windup=0,cooldown=0,resource='',cost=0,require:needs=[],block=[],effects,cue=''}=row
    check((button===''||buttons.includes(button)&&!used.has(button))&&
        (trigger==='press'||button!==''&&trigger==='hold'),'按键重复或触发方式无效','Button in use or invalid trigger',id)
    if(button)used.add(button)
    check(number(cooldown,0,36000)&&number(windup,0,36000),'时间设置无效','Invalid timing',id)
    check(cue===''||valid(cue),'提示名称无效','Invalid cue',id)
    const attr=d.attributes.find(a=>a.id===resource)
    check(number(cost,0)&&(cost===0?resource==='':attr&&cost<=attr.max-(attr.min??0)),'消耗无效','Invalid cost',id)
    gate(d,row,needs,block)
    const {impacts=[],targetRequire=[],targetBlock=[],maxTargets=1}=row
    gate(d,row,targetRequire,targetBlock)
    for(const set of [effects,impacts]){
        check(list(set,0,8)&&new Set(set).size===set.length&&set.every(k=>available(d,'stacks',k)),
            '每组最多 8 个不同的效果','Up to eight distinct effects per group',id)
    }
    check(effects.length+impacts.length>0,'至少选择一个效果','Choose at least one effect',id)
    check(number(maxTargets,1,64)&&(impacts.length||!targetRequire.length&&!targetBlock.length&&maxTargets===1),
        '目标效果和目标条件不匹配','Invalid target limit or target conditions',id)
}

/** Match the player's closed schema, including bounds, distinct references and no partial debits. */
export function parseAbilities(text){
    check(new TextEncoder().encode(text).length<=131072,'技能文件不得超过 128 KiB','Maximum ability file size is 128 KiB')
    const d=checkedJSON(text,tr('技能','Abilities'))
    fields(d,'version attributes tags effects abilities bindings')
    check(d.version===1,'技能版本无效','Expected ability format version 1')
    for(const [group,min,max] of [['attributes',1,32],['tags',0,64],['effects',1,128],['abilities',1,64],['bindings',0,128]]){
        if(!min&&!Object.hasOwn(d,group))continue
        check(list(d[group],min,max),'记录数量超出范围','Invalid record count',group+' / '+min+'–'+max)
        if(group!=='bindings')distinct(d[group],group)
    }
    for(const row of d.attributes){
        fields(row,'id min max value regen period')
        const {id,min=0,max,value=max,regen=0,period=0}=row
        check(number(min)&&number(max)&&min<max&&number(value,min,max),'属性范围无效','Invalid attribute range',id)
        check(number(regen)&&number(period,0,36000)&&(regen===0)===(period===0),
            '恢复量与周期需要同时设置','Set both regeneration and period',id)
    }
    const used=new Set(),targets=new Set()
    for(const e of d.effects)effect(d,e)
    for(const a of d.abilities)action(d,a,used)
    for(const row of d.bindings??[]){
        fields(row,'source key entity field scale offset')
        const {source,key,entity,field,scale=1,offset=0}=row,target=entity+'.'+field
        check(typeof source==='string'&&available(d,source,key)&&valid(entity)&&kinds.includes(field)&&
            !targets.has(target)&&finite(scale,10000)&&finite(offset),'绑定无效或重复','Invalid or duplicate binding',target)
        targets.add(target)
    }
    return d
}
export function encodeAbilities(doc){
    const text=JSON.stringify(doc,null,2)+'\n'
    parseAbilities(text)
    return text
}
export function starter(){
    return {version:1,attributes:[{id:'Energy',max:100,regen:5,period:30},{id:'Speed',value:6,max:16}],
        tags:['Moving','Stunned'],
        effects:[{id:'Boost',attribute:'Speed',amount:4,duration:90,stacks:2,tag:'Moving',cue:'Trail'}],
        abilities:[{id:'Dash',button:'dash',cost:25,resource:'Energy',cooldown:45,block:['Stunned'],effects:['Boost'],cue:'Rush'}],
        bindings:[]}
}
