import {tr,span,btn} from './core.js'
import {calculations,inputs,channelType,compatible} from './logic-operations.js'
import {byName,options,wirePatch} from './logic-wire-edit.js'
import {valuePins} from './logic-values.js'
import {types,events} from './logic-data.js'

const typeLabel=type=>types[type]||tr('任意类型','Any type')
const item=n=>[n.id,n.id+' · '+calculations[n.key].label]
const modes={value:tr('数值','Constant'),source:tr('变量','Variable'),input:tr('输入','Control'),wire:tr('计算','Calculation')}

/** Choose the producer by name when ports are off screen or using the keyboard. */
export function producerField(box,v,n,field,pin,id){
    const rows=options(v.shown,n,pin.type)
    if(!rows.length)return
    const none=tr('不连线','Disconnected')+' · '+typeLabel(pin.type)
    field(box,tr('计算连线','Wire'),id,[['',none],...rows.map(item)],pin.row?.wire||'',
        key=>v.edit(n.id,wirePatch(n,pin.slot,key)))
    if(pin.row?.wire){
        const target=pin.row.wire
        box.append(btn('Focus',tr('定位计算 ','Locate calculation ')+target,()=>v.select(target,true),
            tr('查看 ','Show ')+target,'solid',13))
    }
}

function operand(box,v,n,field,pin,index){
    const row=pin.row,mode=Object.keys(row)[0],key=pin.slot+'-'
    const choices=options(v.shown,n,pin.type)
    const controls=inputs.filter(k=>compatible(pin.type,channelType(k)))
    const available=Object.entries(modes).filter(([k])=>k!=='wire'||choices.length)
    const save=next=>v.edit(n.id,{operands:n.operands.map((current,i)=>i===index?next:current)})
    field(box,tr('来源','Source'),key+'kind',available,mode,kind=>{
        if(kind===mode)return
        const initial={value:0,source:'score',wire:choices[0]?.id,input:controls[0]}
        save({[kind]:initial[kind]})
    })
    const list=mode==='wire'?choices.map(item):mode==='input'?controls.map(k=>[k,events[k]||k]):null
    field(box,modes[mode],key+mode,list,row[mode],value=>save({[mode]:value}))
}

export function calculationFields(root,v,n,group,field,box){
    const spec=calculations[n.key]
    field(box,tr('运算','Operation'),'key',Object.entries(calculations).map(([key,x])=>[key,x.label]))
    const ids=byName(v.data.nodes)
    const rows=v.shown.filter(dest=>valuePins(dest,ids).some(p=>p.row?.wire===n.id))
    const trace=(v.review||v.trace)?.values.get(n.id)
    box.append(span(tr('输出 · ','Output · ')+types[spec.out]+' · '+rows.length+tr(' 处使用',' consumers'),'small muted'))
    if(trace){
        const count=v.review?tr('截至此步计算 ','So far · '):tr('本帧计算 ','Evaluations · ')
        box.append(span(count+trace.count+tr(' 次',''),'small bright'))
        box.append(span(tr('首次 ','First ')+trace.first+tr(' · 末次 ',' · Last ')+trace.value,'mono truncate'))
    }else if(v.review)box.append(span(tr('此步尚未计算','Not evaluated yet'),'small muted'))
    else if(v.trace)box.append(span(tr('本帧未使用','Unused this frame'),'small muted'))
    if(rows.length)field(box,tr('查看引用','Used by'),'consumer',[['',tr('选择节点','Choose node')],...rows.map(r=>[r.id,r.id])],
        '',id=>{if(id)v.select(id,true)})
    for(const [i,pin] of valuePins(n,ids).entries()){
        const input=group(root,'Variable',pin.label,typeLabel(pin.type))
        operand(input,v,n,field,pin,i)
    }
}
