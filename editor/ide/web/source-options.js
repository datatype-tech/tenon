import {state as S,$,el,btn,span,base,input,source} from './core.js'
import {panel} from './dialogs.js'
import {scopeIndex} from './bid-scope.js'
import {index,moduleFile} from './symbols.js'
import {remove,set} from './source-session.js'

const types={number:'数值',integer:'整数',bool:'布尔',string:'字符串'}
const field=/^[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*){0,7}$/
function literal(symbol,doc){
    const m=doc.slice(symbol.from+symbol.name.length).match(/^\s*=\s*(true|false|-?\s*\d+(?:\.\d+)?|"(?:[^"\\]|\\.)*")\s*;/)
    if(m)return m[1][0]==='"'?'string':/^(true|false)$/.test(m[1])?'bool':m[1].includes('.')?'number':'integer'
}
// Suggestions are optional. Only a selected scalar is compiled into a
// probe. In particular no methods, array subscripts or calls are evaluated.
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
    mode.setAttribute('aria-label','命中时')
    mode.append(new Option('暂停','break'),new Option('仅观察','watch'))
    mode.value=old?.watch?'watch':'break'
    const count=input('跳过前几次',old?.skip??0,'number')
    count.min=0;count.max=1000000;count.step=1
    options.append(mode,span('跳过前','small'),count,span('次','small'))
    const table=el('div','stack variable-rows'),list=[],suggestions=choices(site)
    const status=el('small','muted')
    status.setAttribute('role','status')
    const add=btn('Plus','添加变量',()=>row(),'添加变量','solid',14)
    function validate(){
        let issue=''
        const used=new Set()
        for(const {key} of list){
            const name=key.value.trim()
            if(!field.test(name)||name.length>96)issue='请输入变量名或字段路径，如 state.ticks'
            if(used.has(name))issue='同一个变量只能添加一次'
            used.add(name)
        }
        if(!count.value||!count.validity.valid)issue='跳过次数必须为 0 到 1000000 之间的整数'
        add.disabled=list.length>=12
        status.textContent=issue||'最多 12 个标量。变量必须在此处可读，类型由 Bid 在运行前检查。'
        status.classList.toggle('error',!!issue)
        const save=$('modal').querySelector('[data-answer=apply]')
        if(save)save.disabled=!!issue
        return !issue
    }
    function row(name='',kind='number'){
        if(list.length>=12)return
        const key=input('变量或字段',name),type=el('select'),line=el('div','row')
        key.maxLength=96
        const item={key,type}
        list.push(item)
        for(const [value,label] of Object.entries(types))type.append(new Option(label,value))
        type.setAttribute('aria-label','变量类型')
        type.value=kind
        key.oninput=()=>{
            if(suggestions.has(key.value))type.value=suggestions.get(key.value)
            validate()
        }
        line.append(key,type,btn('X','移除变量',()=>{
            list.splice(list.indexOf(item),1)
            line.remove()
            validate()
        }))
        table.append(line)
        if(!name)key.focus()
        validate()
    }
    const head=el('div','row')
    head.append(span('观察变量','fill'),add)
    const quick=el('div','row wrapping variable-chips')
    for(const [name,type] of [...suggestions].slice(0,16)){
        const choose=btn(null,'添加 '+name+' · '+types[type],()=>{
            const item=list.find(x=>x.key.value===name)
            if(item)return item.key.focus()
            const empty=list.find(x=>!x.key.value)
            if(empty){empty.key.value=name;empty.type.value=type;validate()}
            else row(name,type)
        },name,'solid')
        quick.append(choose)
    }
    body.append(here,options,head,table)
    if(quick.childElementCount)body.append(quick)
    if(S.playing)body.append(span('修改变量后需重新运行。暂停与观察模式可在当前试玩中切换。','small muted'))
    body.append(status)
    const actions=[['','取消'],['apply','保存断点','primary','CircleDot']]
    if(old)actions.unshift(['remove','移除','danger'])
    const shown=panel('语句断点 · '+base(site.path),body,actions,'source-dialog')
    count.oninput=validate
    for(const [name,type] of old?.values||[])row(name,type)
    validate()
    const answer=await shown
    if(answer==='remove')return remove(old)
    if(answer==='apply'&&validate())set(site,mode.value==='watch',+count.value,list.map(v=>[v.key.value.trim(),v.type.value]),old)
}
