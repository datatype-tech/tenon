import {tr} from './project-language.js'
import {groups,decorators,name} from './behavior-data.js'

export const find=(doc,id)=>doc.nodes.find(n=>n.id===id)
export const parent=(doc,id)=>doc.nodes.find(n=>n.children?.includes(id))
const fresh=(base,taken)=>{
    let name=base,i=1
    while(taken(name))name=base+(++i)
    return name
}
const renamed=(obj,key,to)=>Object.fromEntries(Object.entries(obj).map(([k,v])=>[k===key?to:k,v]))
const valid=(key,taken)=>{
    if(!name(key)||taken)throw Error(tr('名称无效或已存在','Invalid or duplicate name'))
}
export const freeKey=doc=>fresh('value',k=>Object.hasOwn(doc.blackboard,k))

/** Rename all reads, writes, sensor inputs and output bindings in the same transaction. */
export function renameKey(doc,key,to){
    if(key===to)return
    valid(to,Object.hasOwn(doc.blackboard,to))
    doc.blackboard=renamed(doc.blackboard,key,to)
    if(doc.inputs)doc.inputs=renamed(doc.inputs,key,to)
    for(const n of doc.nodes){
        if(n.source===key)n.source=to
        if(n.key===key)n.key=to
    }
    for(const b of doc.bindings??[])if(b.key===key)b.key=to
}

function replace(doc,id,next){
    const p=parent(doc,id)
    if(p)p.children[p.children.indexOf(id)]=next
    else doc.root=next
}
export function update(doc,id,patch){
    const n=find(doc,id)
    if('id' in patch&&patch.id!==id){
        valid(patch.id,find(doc,patch.id))
        replace(doc,id,patch.id)
    }
    Object.assign(n,patch)
    for(const key of Object.keys(patch))if(patch[key]===undefined)delete n[key]
    return n.id
}

function create(doc,op){
    const id=fresh(op[0].toUpperCase()+op.slice(1),key=>find(doc,key))
    const node={id,op}
    doc.nodes.push(node)
    if(op==='wait'||op==='cooldown')node.ticks=30
    if(op==='repeat')node.count=2
    if(['set','add','test','seek'].includes(op)){
        const key=Object.keys(doc.blackboard).find(k=>op==='test'||!Object.hasOwn(doc.inputs??{},k))
        node.key=key??freeKey(doc)
        if(!key)doc.blackboard[node.key]=0
        node.value=op==='add'?1:0
        if(op==='test')node.test='gt'
        if(op==='seek')node.speed=1
    }
    return node
}

/** Decorators wrap the selected subtree. Siblings preserve their explicit execution order. */
export function insert(doc,id,op,wrap=false){
    const current=find(doc,id),p=parent(doc,id),node=create(doc,op)
    if(Object.hasOwn(decorators,op)||wrap&&Object.hasOwn(groups,op)){
        replace(doc,id,node.id)
        node.children=[id]
    }else{
        if(Object.hasOwn(groups,op))node.children=[create(doc,'wait').id]
        if(Object.hasOwn(groups,current.op))current.children.push(node.id)
        else if(p&&Object.hasOwn(groups,p.op))p.children.splice(p.children.indexOf(id)+1,0,node.id)
        else{
            const group=create(doc,'sequence')
            replace(doc,id,group.id)
            group.children=[id,node.id]
        }
    }
    return node.id
}

export function move(doc,id,target,at){
    const p=parent(doc,id),n=find(doc,target)
    if(!p||!n||!Object.hasOwn(groups,n.op))throw Error(tr('只能移入顺序或选择节点','Move into a sequence or selector'))
    for(let a=n;a;a=parent(doc,a.id))if(a.id===id)throw Error(tr('不能移入自己的子树','Cannot move into the same subtree'))
    if(p!==n&&p.children.length===1)throw Error(tr('原节点需要保留一个子节点','The previous parent needs a child'))
    p.children.splice(p.children.indexOf(id),1)
    n.children.splice(at??n.children.length,0,id)
    return id
}

export function remove(doc,id){
    const p=parent(doc,id),n=find(doc,id),children=n.children??[]
    if(children.length===1)replace(doc,id,children[0])
    else{
        if(!p||!Object.hasOwn(groups,p.op)||p.children.length===1&&!children.length)
            throw Error(tr('请保留根节点和每个分支的至少一个子节点','Keep the root and at least one child per branch'))
        p.children.splice(p.children.indexOf(id),1,...children)
    }
    doc.nodes.splice(doc.nodes.indexOf(n),1)
    return p?.id??doc.root
}
