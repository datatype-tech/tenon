/** A normalized camera keeps tiny props and entire buildings in the same inspection space. */
export function tvgLens({yaw,pitch,distance},width,height){
    const x=Math.cos(yaw),z=Math.sin(yaw),s=Math.sin(pitch),c=Math.cos(pitch)
    const vertical=Math.tan(21*Math.PI/180)
    return {right:[x,0,-z],up:[-s*z,c,-s*x],back:[c*z,s,c*x],distance,
        vertical,horizontal:vertical*width/height,pixels:height/(2*vertical),near:.01,far:distance+3}
}

const dot=(p,q)=>p[0]*q[0]+p[1]*q[1]+p[2]*q[2]
const greater=(a,b)=>a.error>b.error||a.error===b.error&&a.node.i<b.node.i

/** Order candidate child pairs like the engine, with a deterministic tie break by page number. */
function queue(){
    const items=[]
    function push(value){
        let i=items.length
        while(i){
            const p=(i-1)>>1
            if(!greater(value,items[p]))break
            items[i]=items[p]
            i=p
        }
        items[i]=value
    }
    function pop(){
        const first=items[0],last=items.pop()
        if(!items.length)return first
        let i=0
        while(2*i+1<items.length){
            let j=2*i+1
            if(j+1<items.length&&greater(items[j+1],items[j]))j++
            if(!greater(items[j],last))break
            items[i]=items[j]
            i=j
        }
        items[i]=last
        return first
    }
    return {push,pop}
}

/** Estimate one asset from a cold cache. All ancestors stay pinned. A partial pair
 * consumes its read allowance but cannot replace the parent until both pages arrive.
 * @param reads Additional pages available, excluding the always resident root.
 */
export function tvgCut(book,lens,config,reads=Infinity){
    const {cache_kib,gpu_kib,error_px}=config
    const {nodes,root}=book,scale=root.radius||1
    const limit=Math.floor(gpu_kib/6),capacity=cache_kib*1024
    if(root.bytes>capacity||root.slots>limit)throw RangeError('root')
    const selection=[],heap=queue()
    let slots=root.slots,locked=root.bytes,resident=root.bytes,pages=1,encoded=root.length
    let gpu=0,cache=0,pending=0,triangles=0,hidden=0
    const add=node=>{
        if(node.leaf){selection.push(node);return}
        const p=node.center.map((v,i)=>(v-root.center[i])/scale),r=node.radius/scale,z=lens.distance-dot(p,lens.back)
        const outside=(axis,extent)=>Math.abs(dot(p,axis))>z*extent+r*Math.sqrt(1+extent*extent)
        const off=error_px>0&&(z+r<lens.near||z-r>lens.far||outside(lens.right,lens.horizontal)||outside(lens.up,lens.vertical))
        const error=node.error/scale*lens.pixels/Math.max(lens.near,z-r)
        if(off)hidden++
        if(off||error_px>0&&error<=error_px)selection.push(node)
        else heap.push({node,error})
    }
    add(root)
    for(let candidate;(candidate=heap.pop());){
        const n=candidate.node,a=nodes[n.left],b=nodes[n.right]
        const next=slots-n.slots+a.slots+b.slots
        if(next>limit)gpu++
        else if(locked+a.bytes+b.bytes>capacity)cache++
        else{
            locked+=a.bytes+b.bytes
            let loaded=0
            for(const child of [a,b]){
                if(pages-1>=reads)break
                pages++
                loaded++
                resident+=child.bytes
                encoded+=child.length
            }
            if(loaded===2){
                slots=next
                add(a)
                add(b)
                continue
            }
            pending++
        }
        selection.push(n)
    }
    selection.sort((a,b)=>a.i-b.i)
    for(const node of selection)triangles+=node.faces
    return {selection,triangles,pages,slots,resident,encoded,locked,gpu,cache,pending,hidden}
}
