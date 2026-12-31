import {tr,state as S,$,el,btn,span,base,input,source} from './core.js'
import {panel} from './dialogs.js'
import {scopeIndex} from './bid-scope.js'
import {index,moduleFile} from './symbols.js'
import {remove,set} from './source-session.js'
import {comparison} from './source-condition.js'

const types={number:tr('浮点数','Float'),integer:tr('整数','Integer'),bool:tr('布尔','Boolean'),string:tr('字符串','String')}
const field=/^[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*){0,7}$/
function literal(symbol,doc){
    const m=doc.slice(symbol.from+symbol.name.length).match(/^\s*=\s*(true|false|-?\s*\d+(?:\.\d+)?|"(?:[^"\\]|\\.)*")\s*;/)
    if(m)return m[1][0]==='"'?'string':/^(true|false)$/.test(m[1])?'bool':m[1].includes('.')?'number':'integer'
}
/** Suggestions are optional. Only a selected scalar is compiled into a
 * probe. In particular no methods, array subscripts or calls are evaluated. */
function choices(p){
    const doc=index(p.path),env=scopeIndex(doc),result=new Map()
    for(const [name,s] of env.visible(Math.max(0,p.from-1))){
        if(s.from===p.from)continue
        const type=literal(s,doc.text)
        if(type)result.set(name,type)
        if(!s.construct||!s.import)continue
        const path=moduleFile(s.import,p.path)
        if(!S.files.has(path)||source(path)==null)continue
        const child=index(path)
        for(const sym of child.symbols){
            if(sym.depth!==1||sym.owner!==s.construct||sym.private)continue
            const kind=literal(sym,child.text)
            if(kind)result.set(name+'.'+sym.name,kind)
        }
    }
    return result
}
export async function lineOptions(site,old){
    const body=el('div','stack scroller')
    const here=el('div','source-locus')
    here.append(span(site.path+'  ·  '+site.line+':'+site.column,'muted small'),el('code','',site.snippet))
    const options=el('div','row'),mode=el('select')
    mode.setAttribute('aria-label',tr('命中时','On hit'))
    mode.append(new Option(tr('暂停','Pause'),'break'),new Option(tr('仅观察','Watch only'),'watch'))
    mode.value=old?.watch?'watch':'break'
    const count=input(tr('跳过前几次','Skip first hits'),old?.skip??0,'number')
    count.min=0;count.max=1000000;count.step=1
    options.append(mode,span(tr('跳过前','Skip first'),'small'),count,span(tr('次',' hits'),'small'))
    const table=el('div','stack variable-rows'),list=[],suggestions=choices(site)
    const status=el('small','muted')
    const condition=input(tr('命中条件','Condition'),old?.condition||'')
    condition.placeholder=tr('可选条件，如 state.ticks >= 60','Optional, e.g. state.ticks >= 60')
    condition.maxLength=256
    condition.oninput=validate
    const fields=()=>list.map(v=>[v.key.value.trim(),v.type.value,...(v.edit.checked?[true]:[])])
    status.setAttribute('role','status')
    const add=btn('Plus',tr('添加变量','Add variable'),()=>row(),tr('添加变量','Add variable'),'solid',14)
    function validate(){
        let issue=''
        const used=new Set()
        for(const {key} of list){
            const name=key.value.trim()
            if(!field.test(name)||name.length>96)issue=tr('请输入变量名或字段路径，如 state.ticks','Enter a variable or field path such as state.ticks')
            if(used.has(name))issue=tr('同一个变量只能添加一次','A variable can only be added once')
            used.add(name)
        }
        if(!count.value||!count.validity.valid)issue=tr('跳过次数必须为 0 到 1000000 之间的整数','Skip count must be an integer between 0 and 1,000,000')
        if(!issue)try{comparison(condition.value,fields())}catch(error){issue=error.message}
        add.disabled=list.length>=12
        status.textContent=issue||tr('最多 12 个标量。勾选可写后，暂停时可修改运行值。常量和只读字段请保持未勾选。','Up to 12 scalars. Mark writable to edit a value while paused. Leave constants and read-only fields unchecked.')
        status.classList.toggle('error',!!issue)
        const save=$('modal').querySelector('[data-answer=apply]')
        if(save)save.disabled=!!issue
        return !issue
    }
    function row(name='',kind='number',writable=false){
        if(list.length>=12)return
        const key=input(tr('变量或字段','Variable or field'),name),type=el('select'),line=el('div','row')
        key.maxLength=96
        const edit=el('input'),access=el('label','source-access')
        edit.type='checkbox'
        edit.checked=writable
        access.append(edit,span(tr('可写','Writable')))
        const item={key,type,edit}
        list.push(item)
        for(const [value,label] of Object.entries(types))type.append(new Option(label,value))
        type.setAttribute('aria-label',tr('变量类型','Variable type'))
        type.value=kind
        type.onchange=validate
        key.oninput=()=>{
            if(suggestions.has(key.value))type.value=suggestions.get(key.value)
            validate()
        }
        line.append(key,type,access,btn('X',tr('移除变量','Remove variable'),()=>{
            list.splice(list.indexOf(item),1)
            line.remove()
            validate()
        }))
        table.append(line)
        if(!name)key.focus()
        validate()
    }
    const head=el('div','row')
    head.append(span(tr('观察变量','Watch variables'),'fill'),add)
    const quick=el('div','row wrapping variable-chips')
    for(const [name,type] of [...suggestions].slice(0,16)){
        const choose=btn(null,tr('添加 ','Add ')+name+' · '+types[type],()=>{
            const item=list.find(x=>x.key.value===name)
            if(item)return item.key.focus()
            const empty=list.find(x=>!x.key.value)
            if(empty){empty.key.value=name;empty.type.value=type;validate()}
            else row(name,type)
        },name,'solid')
        quick.append(choose)
    }
    body.append(here,options,condition,head,table)
    if(quick.childElementCount)body.append(quick)
    if(S.playing)body.append(span(tr('修改变量后需重新运行。暂停与观察模式可在当前试玩中切换。','Restart after changing variables. You can switch between pausing and watching during play.'),'small muted'))
    body.append(status)
    const actions=[['',tr('取消','Cancel')],['apply',tr('保存断点','Save breakpoint'),'primary','CircleDot']]
    if(old)actions.unshift(['remove',tr('移除','Remove'),'danger'])
    const shown=panel(tr('语句断点 · ','Statement breakpoint · ')+base(site.path),body,actions,'source-dialog')
    count.oninput=validate
    for(const values of old?.values||[])row(...values)
    validate()
    const answer=await shown
    if(answer==='remove')return remove(old)
    if(answer==='apply'&&validate())set(site,mode.value==='watch',+count.value,fields(),old,condition.value.trim())
}
