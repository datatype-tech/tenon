import {tr} from './project-language.js'
import {calculations,compatible,pure,channelType} from './logic-operations.js'
import {valuePins} from './logic-values.js'

export const byName=nodes=>new Map(nodes.map(n=>[n.id,n]))

/** Stop cycles before offering a connection in the inspector or on the board. */
export function upstream(nodes,id){
    const blocked=new Set([id])
    const outgoing=new Map()
    for(const n of nodes){
        if(!pure(n))continue
        for(const row of n.operands)if(row.wire){
            if(!outgoing.has(row.wire))outgoing.set(row.wire,[])
            outgoing.get(row.wire).push(n.id)
        }
    }
    for(const key of blocked)for(const dest of outgoing.get(key)||[])blocked.add(dest)
    return blocked
}

export function options(nodes,n,kind){
    const excluded=pure(n)?upstream(nodes,n.id):new Set()
    return nodes.filter(src=>pure(src)&&src.scope===n.scope&&!excluded.has(src.id)&&compatible(kind,calculations[src.key].out))
}

/** Replace one binding and commit all dependent fields together. Disconnected named
 * arguments revert to the callee's default. Positional inputs and operands revert to zero.
 */
export function wirePatch(n,slot,key){
    if(slot==='main')return {source:undefined,value:key?undefined:0,wire:key||undefined}
    if(slot.startsWith('operand-')){
        const i=Number(slot.slice(8))
        return {operands:n.operands.map((row,j)=>i===j?key?{wire:key}:{value:0}:row)}
    }
    const name=slot.slice(4)
    const args=[...(n.args||[])]
    const index=args.findIndex(p=>p.key===name)
    if(index>=0)args.splice(index,1,...(key?[{key:name,wire:key}]:[]))
    else if(key)args.push({key:name,wire:key})
    return {args:args.length?args:undefined}
}

export function rewire(nodes,before,after){
    const ids=byName(nodes)
    for(const row of nodes){
        for(const pin of valuePins(row,ids)){
            if(pin.row?.wire!==before)continue
            Object.assign(row,wirePatch(row,pin.slot,after))
        }
    }
}

/** Preserve compatible operands when changing the operator, including direct controls. */
export function changeCalculation(nodes,n,key){
    const ids=byName(nodes)
    return calculations[key].inputs.map((kind,i)=>{
        const old=n.operands[i]
        if(old?.wire&&compatible(kind,calculations[ids.get(old.wire).key].out))return old
        if(old?.input&&compatible(kind,channelType(old.input)))return old
        if(old?.source||old?.value!==undefined)return old
        return {value:0}
    })
}

export function insertBinding(nodes,node,source){
    const ids=byName(nodes),kind=calculations[ids.get(source).key].out
    const pin=valuePins(node,ids).find(p=>compatible(p.type,kind))
    if(!pin)throw Error(tr('请选择具有匹配数据输入的节点','Choose a node with a compatible data input'))
    Object.assign(node,wirePatch(node,pin.slot,source))
}

/** Let automatic layout account for operand rows and visible named input ports. */
export function cardHeight(n,ids,show){
    if(pure(n))return 64+22*n.operands.length
    if(n.op==='call'&&show)return 86+22*(ids.get(n.key)?.params?.length||0)
    return 86
}
