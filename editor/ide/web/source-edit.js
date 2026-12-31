/** Edit only scalars compiled with an assignment at the current statement.
 * Keep the captured value intact until the user resumes the suspended invocation. */
import {tr,$,el,span,btn,input,state as S,emit,toast,source} from './core.js'
import {panel} from './dialogs.js'
import {visibleStop} from './source-session.js'

const labels={number:tr('浮点数','Float'),integer:tr('64 位整数','64-bit integer'),bool:tr('布尔值','Boolean'),string:tr('字符串','String')}
function parse(kind,text){
    if(kind==='string'){
        if([...text].length>256||/[\0\uD800-\uDFFF]/u.test(text))
            throw Error(tr('最多 256 个 Unicode 字符，不能包含空字符','Up to 256 Unicode characters. Null characters are not allowed.'))
        return text
    }
    const raw=text.trim()
    if(kind==='bool'){
        if(!['true','false'].includes(raw))throw Error(tr('请选择 true 或 false','Choose true or false'))
        return raw==='true'
    }
    if(kind==='integer'){
        if(!/^-?(0|[1-9]\d{0,18})$/.test(raw)||BigInt.asIntN(64,BigInt(raw))!==BigInt(raw))
            throw Error(tr('请输入有符号 64 位十进制整数','Enter a signed 64-bit decimal integer'))
        return raw
    }
    if(kind!=='number'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(raw)||
        !Number.isFinite(Number(raw)))throw Error(tr('请输入一个有限的浮点数','Enter a finite floating-point number'))
    return Number(raw)
}
const current=p=>S.hold===p&&visibleStop(p.path,source(p.path))
function reset(p,name){
    p.changes.delete(name)
    emit('statement',p)
}
async function edit(p,name,kind){
    if(!current(p))return toast(tr('此处与已编译的语句不同，请重新启动试玩','This statement differs from the compiled version. Restart playback.'))
    const original=p.values[name]
    const body=el('div','stack'),group=el('div','source-locus')
    group.append(span(tr('暂停时 · ','Paused · ')+labels[kind],'small muted'),el('code','',JSON.stringify(original)))
    const field=kind==='bool'?el('select'):kind==='string'?el('textarea'):input(tr('新值','New value'))
    field.setAttribute('aria-label',tr('新值','New value'))
    if(kind==='bool')field.append(new Option('true'),new Option('false'))
    else field.maxLength=kind==='string'?512:80
    field.value=String(p.changes.get(name)?.[2]??original)
    const notice=el('span','small muted')
    notice.setAttribute('role','status')
    body.append(group,field,notice)
    const shown=panel(tr('修改运行值 · ','Edit runtime value · ')+name,body,[['',tr('取消','Cancel')],['stage',tr('暂存修改','Stage change'),'primary','Check']],'source-dialog')
    const save=$('modal').querySelector('[data-answer=stage]')
    function validate(){
        let error=''
        try{parse(kind,field.value)}catch(e){error=e.message}
        save.disabled=!!error
        notice.classList.toggle('error',!!error)
        notice.textContent=error||tr('继续或单步前写入这次试玩。当前语句可能再次修改这个值。','Applies to this run before resuming or stepping. The current statement may change the value again.')
    }
    field.oninput=validate
    field.onkeydown=e=>{
        if(e.key!=='Enter'||e.isComposing||kind==='string')return
        e.preventDefault()
        if(!save.disabled)save.click()
    }
    validate()
    field.focus()
    field.select?.()
    if(await shown!=='stage')return
    if(!current(p))return toast(tr('暂停位置已改变，本次修改已放弃','Pause location changed. The edit was discarded.'))
    const value=parse(kind,field.value)
    if(Object.is(value,original)||kind==='integer'&&value===String(original))return reset(p,name)
    p.changes.set(name,[name,kind,value])
    emit('statement',p)
}

export function variableActions(row,p,name){
    const kind=p.writable.get(name)
    if(!kind||p!==S.hold)return
    const button=btn('Pencil',tr('修改运行值 · ','Edit runtime value · ')+name,()=>edit(p,name,kind),'','tiny',13)
    button.disabled=!current(p)
    row.classList.add('writable-value')
    row.append(button)
    if(!p.changes.has(name))return
    row.classList.add('changed')
    const value=p.changes.get(name)[2]
    const display=kind==='integer'?value:JSON.stringify(value)
    const next=el('div','row pending-value')
    next.append(span(tr('待写入','Pending'),'small'),el('code','fill',display),
        btn('Undo2',tr('撤销待写入 · ','Revert pending change · ')+name,()=>reset(p,name),'','tiny',13))
    row.append(next)
}
