import {axes} from './logic-data.js'
import {surfaceValue} from './logic-surface.js'
import {valuePlans} from './logic-values.js'
import {calculate} from './logic-operations.js'

export const compare={eq:(a,b)=>a===b,ne:(a,b)=>a!==b,lt:(a,b)=>a<b,
    le:(a,b)=>a<=b,gt:(a,b)=>a>b,ge:(a,b)=>a>=b}
const clamp=(value,max)=>Math.max(-max,Math.min(max,value))

const convert=(kind,x)=>kind==='bool'?Number(x!==0):kind==='axis'?clamp(x,1):x

/** Simulate validated graphs in isolation. Preview changes never reach the scene or the project. */
export function simulator(graph){
    const ids=new Map(graph.nodes.map(n=>[n.id,n]))
    const plans=valuePlans(ids)
    const registers=new Map(),outputs=new Map(),due=new Map()
    const waits=graph.nodes.filter(n=>n.op==='wait')
    const events=graph.nodes.filter(n=>n.op==='event')
    let tick=0
    function step(raw={},history){
        const executed=new Set(),command={...raw}
        tick++
        history?.begin(tick,registers,outputs,command)
        const locals=new Map(),calls=new Map(),values=new Map()
        function run(id,frame=registers){
            const value=key=>frame.get(key)??0
            function amountOf(row){
                if(!row)return 0
                if(row.wire)return values.get(row.wire).value
                if(row.input)return row.input==='tick'?tick:Number(command[row.input]??0)
                return row.source?value(row.source):row.value??0
            }
            while(id){
                const n=ids.get(id),{key,op,field}=n
                executed.add(id)
                for(const expr of plans.get(n)){
                    const [a,b,c]=expr.operands
                    const current=calculate(expr.key,amountOf(a),amountOf(b),amountOf(c))
                    const record=values.get(expr.id)
                    if(record){
                        record.value=current
                        record.count++
                    }else values.set(expr.id,{first:current,value:current,count:1,consumer:id})
                    executed.add(expr.id)
                    history?.mark(expr,current,id)
                }
                let amount=amountOf(n)
                if(op==='function'){
                    history?.mark(n,value(key))
                    id=n.next
                    continue
                }
                if(op==='return'){
                    history?.mark(n,amount,history.scope?.caller)
                    return amount
                }
                if(op==='call'){
                    const fn=ids.get(key),input=convert(fn.input,amount)
                    const local=new Map([[fn.key,input]])
                    for(const p of fn.params||[]){
                        const arg=n.args?.find(a=>a.key===p.key)
                        const raw=arg?amountOf(arg):p.value??0
                        local.set(p.key,convert(p.input,raw))
                    }
                    const inputs=fn.params?.length?new Map(local):null
                    history?.enter(n,fn,local)
                    const output=convert(fn.output,run(fn.id,local))
                    history?.leave(n,output,frame)
                    frame.set(field,output)
                    locals.set(fn.id,local)
                    calls.set(id,{input,output,count:1+(calls.get(id)?.count||0)})
                    if(inputs)calls.get(id).inputs=inputs
                    id=n.next
                    continue
                }
                if(op==='wait'){
                    if(!due.has(n))due.set(n,tick+amount)
                    history?.mark(n,due.get(n))
                    return
                }
                if(op==='branch'||op==='if'){
                    const yes=op==='if'?amount!==0:compare[n.test](value(key),amount)
                    id=yes?n.next:n.otherwise
                    history?.mark(n,Number(yes),id||'')
                    continue
                }
                if(op==='variant'||op==='texture'){
                    const label=key+'.'+(op==='texture'?n.slot:'material'),next=amount===0?'':field
                    history?.write(n,'entity',label,outputs.get(label),next)
                    outputs.set(label,next)
                }else if(op==='show'||op==='place'||op==='surface'){
                    if(op==='surface')amount=surfaceValue(field,amount)
                    const label=key+'.'+(op==='show'?'visible':field)
                    history?.write(n,'entity',label,outputs.get(label),amount)
                    outputs.set(label,amount)
                }else if(op==='command'){
                    const next=axes.includes(key)?clamp(amount,1):Number(amount!==0)
                    history?.write(n,'command',key,command[key],next)
                    command[key]=next
                }else{
                    if(op==='read')amount=field==='tick'?tick:Number(command[field]??0)
                    if(op==='multiply')amount*=value(key)
                    if(op==='add')amount+=value(key)
                    const next=clamp(amount,1e6)
                    history?.write(n,'variable',key,frame.get(key),next)
                    frame.set(key,next)
                }
                id=n.next
            }
            return 0
        }
        for(const n of waits){
            if(due.get(n)!==tick)continue
            due.delete(n)
            history?.mark(n,tick,n.next,"resume")
            run(n.next)
        }
        for(const n of events){
            const {key,value}=n
            const hit=key==='begin'?tick===1:key==='tick'?true:key==='timer'?tick%value===0:
                key==='ui'?raw.ui===value:raw[key]
            if(!hit)continue
            executed.add(n.id)
            history?.mark(n,raw[key]??value??tick)
            run(n.next)
        }
        return {tick,executed,command,locals,calls,values,registers:new Map(registers),outputs:new Map(outputs),pending:due.size}
    }
    return {step}
}
