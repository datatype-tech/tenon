import {pure,calculations} from './logic-operations.js'
import {valueText,valuePins} from './logic-values.js'
import {rewire,changeCalculation,insertBinding,cardHeight,byName} from './logic-wire-edit.js'
import {changeParameters,retarget} from './logic-parameters.js'
import {tr} from './project-language.js'
import {events,tests,delay,owner,types,candidates} from './logic-data.js'

const defaults={if:{value:1},event:{key:'tick'},set:{key:'score',value:0},add:{key:'score',value:1},
    multiply:{key:'score',value:2},read:{key:'speed',field:'move'},
    branch:{key:'score',test:'ge',value:1},command:{key:'jump',value:1},
    surface:{key:'Lamp',field:'emission.r',value:1},variant:{key:'Lamp',field:'Bronze',value:1},
    texture:{key:'Clay',field:'Glaze',slot:'albedo_map',value:1},
    show:{key:'Lamp',value:1},place:{key:'Lamp',field:'y',value:1},wait:{value:60}}

export const members=(nodes,scope)=>nodes.filter(n=>owner(n)===scope)
export const functions=nodes=>nodes.filter(n=>n.op==='function')
export const references=(nodes,id)=>nodes.filter(n=>n.op==='call'&&n.key===id)

/** Start with an identity function so that its first invocation is immediately testable. */
export function createFunction(nodes){
    let serial=1
    while(nodes.some(n=>n.id==='Function'+serial||n.id==='Result'+serial))serial++
    const id='Function'+serial,next='Result'+serial
    const fn={id,op:'function',key:'input',input:'number',output:'number',next,x:0,y:0}
    nodes.push(fn,{id:next,op:'return',scope:id,source:fn.key,x:240,y:0})
    return fn
}

export function position(n,i){
    return {x:n.x??i%4*240,y:n.y??Math.floor(i/4)*132}
}

/** Place new nodes near the selected port without covering existing nodes. */
export function insert(nodes,op,port,center,scope=''){
    const visible=members(nodes,scope)
    const id=op[0].toUpperCase()+op.slice(1)
    let serial=1
    while(nodes.some(n=>n.id===id+serial))serial++
    const index=visible.findIndex(n=>n.id===port?.id)
    const attach=index>=0&&op!=='event'&&(op!=='math'||port.edge==='data')
    const anchor=attach?position(visible[index],index):center
    const x=Math.round(anchor.x+(attach?240:0))
    let y=Math.round(anchor.y+(attach&&port.edge==='otherwise'?132:0))
    /** Open a column when splicing into a straight chain. Moving the whole column
     * preserves alignment on adjacent branches and leaves the source order intact.
     */
    const successor=attach&&port.edge!=='data'&&visible[index][port.edge]
    const occupied=visible.map(position)
    if(successor&&visible.some((n,i)=>n.id===successor&&occupied[i].x===x&&occupied[i].y===y)){
        for(const [i,p] of occupied.entries())if(p.x>=x){
            p.x+=240
            visible[i].x=p.x
        }
    }
    const ids=byName(nodes),show=op==='math'||visible.some(pure)
    const node={id:id+serial,op,...defaults[op],x,y}
    if(op==='math')Object.assign(node,{key:'add',operands:[{value:0},{value:1}]})
    if(scope)node.scope=scope
    if(op==='call'){
        const target=candidates(nodes,scope)[0]
        if(!target)throw Error(tr('请先新建可调用的函数','Create a callable function first'))
        node.key=target.id
        node.field='result'
        node.value=0
    }
    if(show&&op==='math'&&port?.edge==='data'&&calculations[ids.get(port.id).key].out==='bool')
        Object.assign(node,{key:'not',operands:[{value:0}]})
    const height=cardHeight(node,ids,show)
    while(occupied.some((p,i)=>Math.abs(p.x-x)<208&&y+height+20>p.y&&p.y+cardHeight(visible[i],ids,show)+20>y))y+=132
    node.y=y
    if(op==='return')node.source=nodes.find(f=>f.id===scope)?.key
    if(attach&&port.edge==='data')insertBinding(nodes,node,port.id)
    else if(attach){
        const origin=visible[index]
        if(op==='return'&&origin[port.edge])throw Error(tr('请先断开已有连线，再插入返回节点','Disconnect existing links before inserting Return'))
        if(origin[port.edge])node.next=origin[port.edge]
        origin[port.edge]=node.id
    }
    nodes.push(node)
    return node
}

export function update(nodes,id,patch){
    const n=nodes.find(row=>row.id===id)
    if(!n)throw Error(tr('节点已经删除','Node deleted'))
    if(patch===null||'id' in patch){
        if(patch&&nodes.some(row=>row!==n&&row.id===patch.id))throw Error(tr('编号已存在','ID already exists'))
        if(pure(n))rewire(nodes,id,patch?.id)
        if(n.op==='function'&&!patch){
            if(references(nodes,id).length)throw Error(tr('仍有节点调用该函数，请先移除调用','Remove calls to this function first'))
            for(let i=nodes.length-1;i>=0;i--)if(nodes[i].scope===id)nodes.splice(i,1)
        }
        for(const row of nodes){
            if(patch&&n.op==='function'){
                if(row.scope===id)row.scope=patch.id
                if(row.op==='call'&&row.key===id)row.key=patch.id
            }
            for(const edge of ['next','otherwise']){
                if(row[edge]!==id)continue
                if(patch)row[edge]=patch.id
                else delete row[edge]
            }
        }
    }
    if(!patch){
        nodes.splice(nodes.indexOf(n),1)
        return null
    }
    if(n.op==='event'&&patch.key&&patch.key!==n.key)
        patch.value=patch.key==='ui'?1:patch.key==='timer'?60:undefined
    if(n.op==='function'&&('key' in patch||'params' in patch))changeParameters(nodes,n,patch)
    if(n.op==='call'&&patch.key&&patch.key!==n.key)retarget(nodes,n,patch.key)
    if(pure(n)&&patch.key&&patch.key!==n.key&&!patch.operands)patch.operands=changeCalculation(nodes,n,patch.key)
    Object.assign(n,patch)
    return n
}

/** Layer each connected component independently. Exclude back edges from ranking,
 * while retaining every wire, node id and the order used for event dispatch.
 */
export function arrange(nodes,scope=''){
    const visible=members(nodes,scope),byId=byName(visible),ids=byName(nodes)
    const show=visible.some(pure),uses=new Map()
    for(const n of visible)for(const {row} of valuePins(n,ids))if(row?.wire){
        if(!uses.has(row.wire))uses.set(row.wire,new Set())
        uses.get(row.wire).add(n.id)
    }
    const rows=new Map(),groups=new Map(),active=new Set(),order=[]
    function visit(n){
        if(rows.has(n))return
        const next=[]
        rows.set(n,{rank:0,next})
        groups.set(n,new Set([n]))
        active.add(n)
        for(const edge of [n.next,n.otherwise,...(uses.get(n.id)||[])]){
            const to=byId.get(edge)
            if(!to)continue
            if(!active.has(to))next.push(to)
            visit(to)
            const group=groups.get(n),other=groups.get(to)
            if(group!==other)for(const item of other){
                group.add(item)
                groups.set(item,group)
            }
        }
        active.delete(n)
        order.push(n)
    }
    for(const n of visible)if(['event','function'].includes(n.op))visit(n)
    for(const n of visible)visit(n)
    for(const n of order.reverse())for(const child of rows.get(n).next)
        rows.get(child).rank=Math.max(rows.get(child).rank,rows.get(n).rank+1)
    let top=0
    for(const group of new Set(visible.map(n=>groups.get(n)))){
        for(const data of [false,true]){
            const height=new Map()
            for(const n of rows.keys()){
                if(!group.has(n)||pure(n)!==data)continue
                const {rank}=rows.get(n)
                const y=height.get(rank)||0
                n.x=rank*240
                n.y=top+y
                height.set(rank,y+cardHeight(n,ids,show)+46)
            }
            if(height.size)top+=Math.max(...height.values())
        }
    }
}

export function expression(n){
    const a=valueText(n)
    if(pure(n))return calculations[n.key].label+'('+n.operands.map(valueText).join(', ')+')'
    if(n.op==='if')return tr('如果 ','If ')+a
    if(delay(n))return (n.op==='wait'?tr('等待 ','Wait '):tr('每 ','Every '))+a+tr(' 帧',' frames')
    switch(n.op){
        case 'function':return n.params?.length?'('+[n.key,...n.params.map(p=>p.key)].join(', ')+') → '+types[n.output||'number']
            :n.key+' · '+types[n.input||'number'].replace(tr('摇杆','Stick'),'')+'→'+types[n.output||'number'].replace(tr('摇杆','Stick'),'')
        case 'call':return n.field+' ← '+n.key+'('+[a,...(n.args||[]).map(p=>p.key+'='+valueText(p))].join(', ')+')'
        case 'return':return '↩ '+a
        case 'event':return events[n.key]+(n.key==='ui'?' #'+a:'')
        case 'read':return n.key+' ← '+n.field
        case 'branch':return n.key+' '+tests[n.test]+' '+a
        case 'texture':return n.key+'.'+n.slot+' ← '+n.field+' · '+a
        case 'variant':return n.key+' ← '+n.field+' · '+a
        case 'surface':
        case 'place':return n.key+'.'+n.field+' ← '+a
        case 'show':return n.key+'.visible ← '+a
        case 'add':return n.key+' += '+a
        case 'multiply':return n.key+' ×= '+a
        default:return n.key+' ← '+a
    }
}
