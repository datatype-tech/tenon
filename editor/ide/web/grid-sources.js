/** Match the native distance test. A fresh preview may start outside all regions. */
export function locateSource(rows,x,z,prior=-1){
    let best=-1,score=Infinity
    for(const [i,row] of rows.entries()){
        const dx=x-row.x,dz=z-row.z,d=dx*dx+dz*dz
        if(d>row.radius*row.radius)continue
        const value=i===prior?d*.9:d
        if(value<score){best=i;score=value}
    }
    return best
}

/** Evaluate a tick from a known active region, resolving the winner and the best
 * preparation candidate independently. Equal priorities use first submission. */
export function sourcePlan(rows,sources,horizon,prior=-1){
    const interests=new Map(),points=[]
    let focus=-1,priority=-1,sequence=0
    function request(region,rank){
        if(region>=0&&(!interests.has(region)||rank>interests.get(region).rank))
            interests.set(region,{region,rank,order:sequence++})
    }
    for(const source of sources){
        const {x,z,vx,vz,activate}=source
        const tx=x+horizon*vx,tz=z+horizon*vz
        const at=locateSource(rows,x,z,prior),ahead=locateSource(rows,tx,tz)
        if(activate&&at>=0&&priority<source.priority){
            priority=source.priority
            focus=at
        }
        request(at,2*source.priority+1)
        request(ahead,2*source.priority)
        points.push({x,z,tx,tz,at,ahead})
    }
    const ranked=[...interests.values()].sort((a,b)=>b.rank-a.rank||a.order-b.order)
    const queue=ranked.map(item=>item.region).filter(i=>i!==focus)
    const lead=queue.find(i=>focus>=0||i!==prior)??-1
    if(focus>=0)queue.unshift(focus)
    return {focus,lead,queue,points}
}

/** Estimate cold encoded payloads, independently of cache eviction and decoded resources. */
export function sourceCost(rows,queue,lookup){
    let total=0,blocks=0,missing=0
    const seen=new Set()
    for(const i of queue){
        for(const key of rows[i].files){
            if(seen.has(key))continue
            seen.add(key)
            const size=lookup(key)
            if(!Number.isSafeInteger(size)||size<1){missing++;continue}
            total+=size
            blocks+=Math.ceil(size/65536)
        }
    }
    return {files:seen.size,total,blocks,missing}
}

function decimal(value){
    return Number.isInteger(value)?String(value)+'.0':String(value)
}

/** Bid passes object fields by value. Return the updated World before the caller commits the tick. */
export function sourceCode(sources){
    const out=['/** Queue observer positions before each simulation step.',
        ' * @return The updated world. Call world = queue_sources(world), then world.stream().',
        ' */','var queue_sources(world) => {']
    for(const s of sources){
        const point=[s.x,s.z,s.vx,s.vz].map(decimal)
        out.push('    world.source('+[...point,s.priority,s.activate].join(', ')+');')
    }
    return [...out,'    return world;','}',''].join('\n')
}

/** Indicate motion towards the lookahead point and region residency intent in world units. */
export function drawObservers(ctx,x,y,scale,rows,plan,selected){
    ctx.save()
    ctx.lineWidth=1.5
    for(const i of plan.queue){
        const row=rows[i]
        ctx.strokeStyle=i===plan.focus?'#ff9e79':i===plan.lead?'#73e9cb':'#85b2ff'
        ctx.setLineDash(i===plan.focus?[]:[4,4])
        ctx.beginPath()
        ctx.arc(x(row.x),y(row.z),row.radius*scale,0,2*Math.PI)
        ctx.stroke()
    }
    ctx.setLineDash([])
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.font='600 11px ui-monospace,monospace'
    function point(i){
        const p=plan.points[i],cx=x(p.x),cy=y(p.z),endX=x(p.tx),endY=y(p.tz)
        const color=selected===i?'#ffb195':'#a7ccff'
        if(Math.hypot(cx-endX,cy-endY)>12){
            ctx.beginPath()
            ctx.moveTo(cx,cy)
            ctx.lineTo(endX,endY)
            ctx.strokeStyle=color
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(endX,endY,4,0,2*Math.PI)
            ctx.fillStyle=color
            ctx.fill()
        }
        ctx.beginPath()
        ctx.arc(cx,cy,selected===i?13:11,0,2*Math.PI)
        ctx.fillStyle=color
        ctx.fill()
        ctx.strokeStyle='#26272e'
        ctx.stroke()
        ctx.fillStyle='#181b21'
        ctx.fillText(String(i+1).padStart(2,'0'),cx,cy)
    }
    plan.points.forEach((_,i)=>{if(i!==selected)point(i)})
    point(selected)
    ctx.restore()
}
