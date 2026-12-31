import {tr} from './project-language.js'
/** A comparison references a scalar already selected for inspection. It never runs Bid code. */
export function comparison(text,fields){
    const expression=text?.trim()
    if(!expression)return null
    const match=/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*){0,7})\s*(==|!=|<=|>=|<|>)\s*(.+)$/.exec(expression)
    if(!match||expression.length>256)throw Error(tr('条件示例 · state.ticks >= 60','Example · state.ticks >= 60'))
    const [,name,op,raw]=match
    const kind=fields.find(([field])=>field===name)?.[1]
    if(!kind)throw Error(tr('请先在下方添加变量 ','First add variable ')+name)
    const equality=op==='=='||op==='!='
    if(kind==='integer'){
        if(!/^-?(0|[1-9]\d*)$/.test(raw)||BigInt(raw)<-(1n<<63n)||BigInt(raw)>=(1n<<63n))
            throw Error(tr('请输入 64 位整数','Enter a 64-bit integer'))
        return [name,kind,op,raw]
    }
    let target
    try{target=JSON.parse(raw)}catch{}
    if(kind==='number'&&!Number.isFinite(target))throw Error(tr('请填写有限数值','Enter a finite number'))
    if(kind==='bool'&&(typeof target!=='boolean'||!equality))throw Error(tr('布尔比较使用 == 或 != 与 true 或 false','Compare booleans with == or != and true or false'))
    if(kind==='string'&&(typeof target!=='string'||!equality))throw Error(tr('字符串比较使用 == 或 != 与双引号字符串','Compare strings with == or != and a double-quoted string'))
    return [name,kind,op,target]
}
