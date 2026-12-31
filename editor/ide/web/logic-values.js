import {tr} from './project-language.js'
import {calculations,acceptsSource,pure,compatible,inputs,channelType,operandName} from './logic-operations.js'

/** Each operand has exactly one origin. Existing source/value fields on actions stay compatible. */
export function checkValues(n,fail,name){
    if('wire' in n&&(!acceptsSource(n)||!name(n.wire)||'value' in n||'source' in n))
        fail(tr('计算连线与数值、来源变量只能选一种','A wire cannot be combined with a value or variable'))
    if(pure(n)!==('operands' in n))fail(tr('仅计算节点需要操作数','Only calculations require operands'))
    if(!pure(n))return
    if(['next','otherwise','value','source'].some(k=>k in n))fail(tr('计算节点没有执行端口或独立的数值字段','Calculations have no execution ports or standalone values'))
    if(!Object.hasOwn(calculations,n.key))fail(tr('未知运算','Unknown calculation'))
    const spec=calculations[n.key]
    if(!Array.isArray(n.operands)||n.operands.length!==spec.inputs.length)
        fail(tr('运算需要 ','Calculation requires ')+spec.inputs.length+tr(' 个输入',' inputs'))
    for(const [i,row] of n.operands.entries()){
        if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==1)
            fail(tr('每个操作数只取一个来源','Choose a single source per operand'))
        const [kind]=Object.keys(row),v=row[kind]
        const ok=kind==='source'||kind==='wire'?name(v):
            kind==='value'?Number.isFinite(v)&&Math.abs(v)<=1e6:
            kind==='input'&&inputs.includes(v)&&compatible(spec.inputs[i],channelType(v))
        if(!ok)fail(operandName(n.key,i)+tr(' 输入无效或类型不匹配',' has an invalid or incompatible input'))
    }
}

function expected(n,ids){
    if(n.op==='call')return ids.get(n.key)?.input??'number'
    if(n.op==='return')return ids.get(n.scope)?.output??'number'
    if(n.op==='command')return channelType(n.key)
    if(n.op==='if'||n.op==='show')return 'bool'
    return n.op==='set'?'any':'number'
}

/** Slots remain stable when named arguments are omitted or reordered. */
export function valuePins(n,ids){
    if(pure(n))return n.operands.map((row,i)=>({slot:'operand-'+i,row,
        label:operandName(n.key,i),type:calculations[n.key].inputs[i]}))
    if(!acceptsSource(n))return []
    const fn=n.op==='call'&&ids.get(n.key)
    const result=[{slot:'main',row:n,label:fn?.key||tr('输入','Input'),type:expected(n,ids)}]
    if(fn?.op==='function')for(const p of fn.params||[]){
        const row=n.args?.find(a=>a.key===p.key)
        result.push({slot:'arg-'+p.key,row,label:p.key,type:p.input||'number'})
    }
    return result
}

/** Validate and compile every wire. De-duplicate dependencies in postorder separately
 * for each statement so that a later command or variable write is always visible.
 */
export function valuePlans(ids,fail=(n,msg)=>{throw Error(n.id+' · '+msg)}){
    const plans=new Map(),active=new Set()
    function visit(n){
        if(plans.has(n))return plans.get(n)
        if(active.has(n))fail(n,tr('计算连线形成循环','Cycle in calculation inputs'))
        active.add(n)
        const needed=new Set()
        for(const pin of valuePins(n,ids)){
            const key=pin.row?.wire
            if(!key)continue
            const src=ids.get(key)
            if(!pure(src)||src.scope!==n.scope)
                fail(n,tr('连线需连接同一张图中的计算节点 ','Expected a calculation in this graph · ')+key)
            const kind=calculations[src.key].out
            if(!compatible(pin.type,kind))
                fail(n,pin.label+tr(' 需要 ',' expects ')+pin.type+tr('，当前为 ', ', got ')+kind)
            for(const dep of visit(src))needed.add(dep)
            needed.add(src)
        }
        active.delete(n)
        const list=[...needed]
        plans.set(n,list)
        return list
    }
    for(const n of ids.values())visit(n)
    return plans
}

/** Keep text and inspector descriptions consistent for variables, literals and wires. */
export const valueText=row=>row?.wire?'@'+row.wire:row?.input?'$'+row.input:row?.source||String(row?.value??0)
