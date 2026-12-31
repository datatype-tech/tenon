/** File identity is the complete project-relative path. Multiple properties
 * pointing at the same image share one edge but retain every source location. */
function add(map,key,item){
    if(!map.has(key))map.set(key,[])
    map.get(key).push(item)
}
export function indexLinks(graph,files){
    const all=new Map()
    const meta=new Map(graph.nodes.map(n=>[n.id,n]))
    function node(id){
        if(all.has(id))return all.get(id)
        const info=meta.get(id),f=files.get(id)
        const external=id.startsWith('sdk/')||id.startsWith('$sdk/')
        const n={id,file:f,external,missing:!f&&(!external||!!info?.missing),
            size:f?.size??info?.size??null,kind:f?.kind||info?.kind||'',
            incoming:new Map(),outgoing:new Map(),local:[],issues:[]}
        all.set(id,n)
        return n
    }
    for(const f of files.values())if(f.kind!=='dir')node(f.path)
    for(const e of graph.edges){
        if(!e.from||!e.to)continue
        const src=node(e.from),dest=node(e.to)
        if(src===dest){src.local.push(e);continue}
        add(src.outgoing,e.to,e)
        add(dest.incoming,e.from,e)
    }
    for(const issue of graph.issues)if(issue.file)node(issue.file).issues.push(issue)
    return all
}
export function closure(all,start,dir,limit=Infinity){
    const seen=new Map([[start,0]]),queue=[start]
    let size=0,unknown=0,missing=0
    for(const id of queue){
        const depth=seen.get(id)
        if(depth>=limit)continue
        for(const key of all.get(id)[dir].keys()){
            if(seen.has(key))continue
            const n=all.get(key)
            seen.set(key,depth+1)
            queue.push(key)
            if(n.missing)missing++
            else if(n.size==null)unknown++
            else size+=n.size
        }
    }
    seen.delete(start)
    return {seen,count:seen.size,size,unknown,missing}
}
export function routes(all,root,dir,stop){
    if(stop===root)return [root]
    const via=new Map([[root,null]]),queue=[root]
    for(const id of queue){
        for(const next of all.get(id)[dir].keys()){
            if(via.has(next))continue
            via.set(next,id)
            if(next===stop){
                const path=[]
                for(let at=next;at;at=via.get(at))path.push(at)
                return path.reverse()
            }
            queue.push(next)
        }
    }
    return []
}
const horizontal=278,vertical=92
export const width=208,height=72
export function arrangeLinks(all,id,depth=1,direction='both',capacity=120){
    const layers=new Map([[0,[id]]]),placed=new Map([[id,0]])
    const incoming=closure(all,id,'incoming',direction==='outgoing'?0:depth).seen
    const outgoing=closure(all,id,'outgoing',direction==='incoming'?0:depth).seen
    const keys=new Set([...incoming.keys(),...outgoing.keys()])
    const order=k=>(outgoing.get(k)??Infinity)<=(incoming.get(k)??Infinity)?outgoing.get(k):-incoming.get(k)
    const sorted=[...keys].sort((a,b)=>Math.abs(order(a))-Math.abs(order(b))||
        Number(all.get(b).missing)-Number(all.get(a).missing))
    for(const key of sorted.slice(0,capacity-1)){
        const column=order(key)
        add(layers,column,key)
        placed.set(key,column)
    }
    /** Keep related siblings together by sorting each layer by its parent. */
    const positions=new Map(),wires=[]
    for(const [col,rows] of [...layers].sort(([a],[b])=>Math.abs(a)-Math.abs(b))){
        if(col){
            const first=new Map()
            for(const key of rows){
                const item=all.get(key)
                const path=col<0?item.outgoing:item.incoming
                let closest=Infinity
                for(const name of path.keys())if(placed.get(name)===col-Math.sign(col))
                    closest=Math.min(closest,positions.get(name).y)
                first.set(key,closest)
            }
            rows.sort((a,b)=>first.get(a)-first.get(b)||a.localeCompare(b))
        }
        rows.forEach((key,i)=>positions.set(key,{x:col*horizontal,y:(i-(rows.length-1)/2)*vertical,col}))
    }
    let links=0
    for(const [from] of placed)for(const [to,refs] of all.get(from).outgoing){
        if(!placed.has(to))continue
        links++
        if(wires.length<600||from===id||to===id)wires.push({from,to,refs})
    }
    return {positions,wires,omitted:sorted.length+1-positions.size,hidden:links-wires.length}
}
export function impact(all,id){
    const result={root:id,schema:1}
    for(const dir of ['incoming','outgoing']){
        const {seen,...totals}=closure(all,id,dir)
        result[dir]={...totals,files:[...seen].map(([path,depth])=>{
            const {size,missing,external}=all.get(path)
            return {path,depth,size,missing,external}
        })}
    }
    const from=new Set([id,...result.incoming.files.map(f=>f.path),...result.outgoing.files.map(f=>f.path)])
    result.edges=[]
    for(const key of from){
        const node=all.get(key)
        for(const e of node.local)result.edges.push(e)
        for(const [dest,refs] of node.outgoing)if(from.has(dest))for(const e of refs)result.edges.push(e)
    }
    return result
}
