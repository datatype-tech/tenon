import {tr,el,span,btn,guard} from './core.js'
import {abilityDebug} from './logic-debug.js'
import {names,sources,kinds,buttons} from './ability-data.js'
import {channels,glyph,sections,title,rename,remove,toggle,shift} from './ability-edit.js'

const none=tr('无','None')
const optional=keys=>[['',none],...keys]
const bounds=(min=0,max=36000,step=1)=>({min,max,step})

/** Changes are validated on a draft. An invalid entry leaves the saved document untouched. */
export function abilityFields(root,v,group,heading){
    const {data,section,index}=v,row=data[section]?.[index]
    if(!row)return
    heading(root,glyph[section],title(section,row),sections[section])
    const box=group(root,'SlidersHorizontal',tr('配置','Settings'),tr('60 帧 / 秒','60 ticks / s'))
    const edit=fn=>v.commit(d=>{fn(d[section][index],d)})
    function field(key,label,value,choices,apply){
        const line=el('label','row logic-field'),pick=Array.isArray(choices)
        const input=el(pick?'select':'input','fill')
        input.id='ability-'+key
        input.setAttribute('aria-label',label)
        input.disabled=!v.tab.editable
        if(pick)for(const opt of choices)input.append(Array.isArray(opt)?new Option(opt[1],opt[0]):new Option(opt,opt))
        else if(choices)Object.assign(input,{type:'number',required:true,...choices})
        else Object.assign(input,{maxLength:64,spellcheck:false})
        input.value=value
        input.onchange=guard(()=>{
            try{
                if(!input.checkValidity())throw Error(tr('请检查输入范围','Check the value range')+' · '+label)
                const next=input.type==='number'?input.valueAsNumber:input.value.trim()
                edit((r,d)=>{if(apply)apply(r,next,d);else r[key]=next})
            }catch(error){input.value=value;throw error}
        })
        line.append(span(label,'sub'),input)
        box.append(line)
    }
    function chips(label,key,values){
        if(!values.length)return
        const target=group(root,'ListTree',label)
        const list=el('div','ab-chips')
        const selected=row[key]??[]
        for(const id of [...selected,...values.filter(id=>!selected.includes(id))]){
            const b=btn(null,id,()=>edit(r=>toggle(r,key,id)),id,'ab-chip')
            b.setAttribute('aria-pressed',String(selected.includes(id)))
            b.dataset.option=key+'-'+id
            const only=key==='effects'||key==='impacts'
            b.disabled=!v.tab.editable||only&&selected.includes(id)&&row.effects.length+(row.impacts?.length??0)===1
            list.append(b)
        }
        target.append(list)
    }
    if(section!=='bindings')field('id',tr('名称','Name'),title(section,row),null,(_,name,d)=>rename(d,section,index,name))
    const stats=names(data,'attributes'),tags=data.tags??[]
    if(section==='abilities'){
        const available=buttons.filter(key=>data.abilities.every(a=>a===row||a.button!==key))
        field('button',tr('输入','Input'),row.button??'',optional(available),(r,value)=>{
            r.button=value
            if(!value)delete r.trigger
        })
        if(row.button)field('trigger',tr('触发','Trigger'),row.trigger??'press',
            [['press',tr('按下','Press')],['hold',tr('按住','Hold')]])
        field('windup',tr('蓄力帧数','Windup'),row.windup??0,bounds())
        field('cooldown',tr('冷却帧数','Cooldown'),row.cooldown??0,bounds())
        field('resource',tr('消耗属性','Resource'),row.resource??'',optional(stats),(r,key)=>{
            r.resource=key
            const attr=data.attributes.find(a=>a.id===key)
            r.cost=attr?Math.min(r.cost||1,attr.max-(attr.min??0)):0
        })
        if(row.resource)field('cost',tr('消耗量','Cost'),row.cost,bounds(1,1e6))
        field('cue',tr('提示名称','Cue'),row.cue??'')
        abilityDebug.probeFields(root,v,row,group)
        chips(tr('自身效果','Effects on self'),'effects',names(data,'effects'))
        chips(tr('命中效果','Effects on hit'),'impacts',names(data,'effects'))
        if(row.impacts?.length){
            field('maxTargets',tr('目标上限','Max targets'),row.maxTargets??1,bounds(1,64))
            chips(tr('目标需要标签','Target must have'),'targetRequire',tags)
            chips(tr('目标免疫标签','Target immunity'),'targetBlock',tags)
        }
        chips(tr('需要标签','Required tags'),'require',tags)
        chips(tr('阻止标签','Blocked tags'),'block',tags)
    }else if(section==='attributes'){
        const range=bounds(-1e6,1e6)
        field('min',tr('最小值','Minimum'),row.min??0,range)
        field('max',tr('最大值','Maximum'),row.max,range)
        field('value',tr('初始值','Initial'),row.value??row.max,bounds(row.min??0,row.max))
        field('regen',tr('恢复量','Regeneration'),row.regen??0,range,(r,value)=>{
            r.regen=value
            r.period=value?r.period||60:0
        })
        if(row.regen)field('period',tr('间隔帧数','Period'),row.period,bounds(1))
    }else if(section==='effects'){
        field('attribute',tr('作用属性','Attribute'),row.attribute??'',row.tag?optional(stats):stats,(r,key)=>{
            r.attribute=key
            r.amount=key?r.amount||1:0
            if(!key)r.period=0
        })
        if(row.attribute)field('amount',tr('变化量','Amount'),row.amount,bounds(-1e6,1e6))
        field('duration',tr('持续帧数','Duration'),row.duration??0,bounds(row.attribute?0:1),(r,n)=>{
            r.duration=n
            if(!n)for(const k of ['tag','stacks','period','policy'])delete r[k]
            else if(r.period>n)r.period=n
        })
        if(row.duration){
            if(row.attribute)field('period',tr('周期帧数','Period'),row.period??0,bounds(0,row.duration))
            field('stacks',tr('叠层上限','Stack limit'),row.stacks??1,bounds(1,16))
            field('policy',tr('叠层方式','Stacking'),row.policy??'refresh',
                [['refresh',tr('刷新时间','Refresh')],['keep',tr('保持时间','Keep time')],['deny',tr('满层拒绝','Block at cap')]])
            if(tags.length)field('tag',tr('授予标签','Grant tag'),row.tag??'',row.attribute?optional(tags):tags)
        }
        field('cue',tr('提示名称','Cue'),row.cue??'')
        const help=!row.duration?tr('立即改变基础值','Changes the base value immediately'):
            row.period?tr('每个周期改变一次基础值','Changes the base value every period'):
            tr('到期时自动撤销临时加成和标签','Temporary modifiers and tags expire automatically')
        box.append(span(help,'muted small'))
    }else if(section==='bindings'){
        const types=Object.entries(channels).filter(([k])=>names(data,sources[k]).length)
        field('source',tr('来源','Source'),row.source,types,(r,key)=>{
            r.source=key
            r.key=names(data,sources[key])[0]
        })
        field('key',tr('引用','Reference'),row.key,names(data,sources[row.source]))
        field('entity',tr('实体','Entity'),row.entity)
        field('field',tr('通道','Channel'),row.field,kinds)
        field('scale',tr('缩放','Scale'),row.scale??1,bounds(-10000,10000,'any'))
        field('offset',tr('偏移','Offset'),row.offset??0,bounds(-1e6,1e6,'any'))
    }
    if(!v.tab.editable)return
    const buttonsRow=el('div','row ab-order')
    for(const [n,name,key] of [[-1,'ArrowUp',tr('上移','Move up')],[1,'ArrowDown',tr('下移','Move down')]]){
        const b=btn(name,key,()=>v.commit(d=>shift(d[section],index,n)))
        b.disabled=!data[section][index+n]
        buttonsRow.append(b)
    }
    buttonsRow.append(btn('Trash2',tr('删除记录','Delete record'),()=>v.commit(d=>remove(d,section,index)),tr('删除','Delete'),'solid'))
    box.append(buttonsRow)
}
