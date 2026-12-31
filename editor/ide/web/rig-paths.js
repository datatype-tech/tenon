import {tr} from './project-language.js'
/** Collect unique editable names in file order. Anonymous nodes can lie on a path. */
export function names(nodes){
    const counts=new Map()
    for(const {name} of nodes)counts.set(name,(counts.get(name)||0)+1)
    return nodes.filter(n=>!n.fixed&&n.name&&counts.get(n.name)===1).map(n=>n.name)
}

const valid=name=>new TextEncoder().encode(name).length<=128
export const pins=data=>data.controls.filter(c=>c.type==='pin')

/** Precompute ancestry for the menu and the limit panel. An entry at depth zero
 * is an effector and cannot be its own root. Fixed matrices stop traversal.
 * @param nodes Ordered nodes returned by the engine pose request.
 */
export function skeleton(nodes){
    const paths=new Map(),allowed=new Set(names(nodes).filter(valid))
    for(const [i,node] of nodes.entries()){
        if(!allowed.has(node.name))continue
        const route=[]
        for(let j=i;nodes[j]&&!nodes[j].fixed&&route.length<32;j=nodes[j].parent)route.push(j)
        paths.set(node.name,route)
    }
    function ancestors(name){
        return (paths.get(name)||[]).slice(1).map(i=>nodes[i].name).filter(name=>allowed.has(name))
    }
    function roots(items){
        if(!items.length)return []
        const first=ancestors(items[0].bone)
        const shared=items.slice(1).map(p=>new Set(ancestors(p.bone)))
        return first.filter(n=>shared.every(s=>s.has(n)))
    }
    const onPath=(above,below)=>ancestors(below).includes(above)
    const terminal=(bone,items)=>!items.some(p=>onPath(bone,p.bone))
    function choices(data,edit){
        const others=pins(data).filter(c=>c!==edit)
        if(others.length>=8)return []
        const taken=new Set(others.map(c=>c.bone))
        const locked=others.filter(c=>c.lock)
        const root=data.body?.root
        return [...paths.keys()].filter(name=>!taken.has(name)&&
            (root?onPath(root,name):ancestors(name).length>0)&&
            !locked.some(p=>onPath(p.bone,name))&&(!edit?.lock||terminal(name,others)))
    }
    /** Return addressable joints on the union of all paths in skeleton order. */
    function joints(data){
        const selected=new Set(),items=pins(data),root=data.body.root
        for(const p of items){
            const path=paths.get(p.bone)||[]
            const index=path.findIndex(i=>nodes[i].name===root)
            if(index<1||!allowed.has(root))throw Error(tr('所有目标都必须是求解根下 31 段以内的骨骼','Choose targets within 31 segments of the solver root'))
            if(p.lock&&!terminal(p.bone,items))throw Error(tr('只有末端目标可以锁定朝向','Only endpoints support orientation locks'))
            for(let i=0;i<=index;i++)selected.add(path[i])
        }
        if(selected.size>96)throw Error(tr('联合求解最多包含 96 个关节','Up to 96 joints per solve'))
        return nodes.filter((n,i)=>selected.has(i)&&allowed.has(n.name)).map(n=>n.name)
    }
    return {ancestors,choices,roots,joints,terminal}
}

/** Remove stale constraints only when the user changes the set of active paths. */
export function prune(data,nodes){
    if(!pins(data).length){delete data.body;return}
    const joints=new Set(skeleton(nodes).joints(data))
    if(data.body.limits)data.body.limits=data.body.limits.filter(l=>joints.has(l.bone))
}
