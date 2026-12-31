/** Rank only measured real-frame intervals. Presentation counts can include generated frames. */
export function pacing(sample,fps){
    const points=sample?.intervalsUs
    if(!Number.isInteger(fps)||fps<24||fps>480||!Array.isArray(points)||points.length<20||
        sample.frames!==points.length||!points.every(n=>Number.isSafeInteger(n)&&n>0))return null
    const sorted=[...points].sort((a,b)=>a-b)
    const p95=sorted[Math.ceil(points.length*.95)-1]
    const sum=points.reduce((a,b)=>a+b,0)
    return {p95,misses:points.filter(n=>n*fps>1e6).length,total:points.length,
        pass:sum*fps<=points.length*1e6&&p95*fps<=1e6}
}

function sameGPU(a,b){
    return a&&b&&['name','type','vendor','device','driver'].every(k=>a[k]!==undefined&&a[k]===b[k])
}

/** Among profiles meeting both budgets, prefer the widest minimum measured input.
 * @param report Last completed run held by the local game library.
 * @param fps Requested real frames per second.
 */
export function rankSeries(report,fps){
    const rows=report?.rows,plans=report?.settings?.series
    const native=report?.native
    if(!Array.isArray(plans)||!Array.isArray(rows)||!pacing(native,fps))return []
    const list=[]
    for(const [index,row] of rows.entries()){
        const m=row.device,plan=plans[index],timing=pacing(m,fps)
        if(row.phase!=='done'||!timing||!plan||!sameGPU(native.adapter,m.adapter)||
            timing.total!==native.frames||!Number.isInteger(m.minWidth)||m.minWidth<1)continue
        list.push({...timing,index,plan,width:m.minWidth,simulation:!!(native.test||m.test||m.adapter.type==='4')})
    }
    return list.sort((a,b)=>
        Number(a.simulation)-Number(b.simulation)||Number(b.pass)-Number(a.pass)||
        (a.pass?b.width-a.width:0)||a.misses-b.misses||a.p95-b.p95||b.width-a.width||a.index-b.index)
}
