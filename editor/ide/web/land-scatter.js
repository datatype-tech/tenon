import {compileFilter} from './land-filter.js'
import {index,coord,normal,height,clamp} from './land-grid.js'

/** Compose the normal basis with yaw and independent local scale, in row-major order. */
function transform(x,y,z,yaw,size,n){
    const inv=1/Math.sqrt(n[0]*n[0]+n[1]*n[1])
    const a=[n[1]*inv,-n[0]*inv,0]
    const b=[a[1]*n[2],-a[0]*n[2],a[0]*n[1]-a[1]*n[0]]
    const c=Math.cos(yaw),s=Math.sin(yaw),m=[]
    for(let k=0;k<3;k++)m.push((c*a[k]-s*b[k])*size[0],n[k]*size[1],(s*a[k]+c*b[k])*size[2],[x,y,z][k])
    return m
}

/** Each layer restarts its deterministic random stream. Earlier layers keep their spacing.
 * @param data Normalized terrain asset.
 * @param g Graded surface and final density.
 * @return Placements in the same order as the runtime hierarchy.
 */
export function scatter(data,g){
    const plots=[],bins=new Array(1024)
    const cell=x=>clamp(Math.floor((x/g.span+.5)*32),0,31)
    let maxGap=0
    function busy(x,z,gap){
        const r=Math.max(gap,maxGap)
        if(!r)return false
        const left=cell(x-r),right=cell(x+r)
        for(let b=cell(z-r);b<=cell(z+r);b++)for(let a=left;a<=right;a++){
            const points=bins[b*32+a]
            if(!points)continue
            for(const p of points)if((p.x-x)**2+(p.z-z)**2<Math.max(gap,p.gap)**2)return true
        }
        return false
    }
    data.scatter.forEach((a,layer)=>{
        const filter=a.filter?compileFilter(a.filter,data,g):null
        let seed=a.seed
        const next=()=>((seed=seed*48271%2147483647)/2147483647)
        const limit=Math.cos(a.slope*Math.PI/180),end=plots.length+a.count
        for(let i=0;i<a.count*16&&plots.length<end;i++){
            const x=(next()-.5)*g.span,z=(next()-.5)*g.span,test=next()*255,yaw=next()*360
            const variation=1+(next()*2-1)*a.variation
            const pixel=index(g,x,z),density=g.density[pixel]
            if(test>=density||busy(x,z,a.spacing))continue
            const y=height(g,x,z)
            if(y<a.low||y>a.high)continue
            const n=normal(g,Math.round(coord(g,x)),Math.round(coord(g,z)))
            if(n[1]<limit||(filter&&test>=density*filter(x,z,y,n[1],pixel)))continue
            const size=a.size.map(v=>v*variation)
            const matrix=transform(x,y,z,yaw*Math.PI/180,size,a.align?n:[0,1,0])
            const plant={layer,x,y,z,matrix,size,gap:a.spacing}
            const bin=cell(z)*32+cell(x)
            if(!bins[bin])bins[bin]=[]
            bins[bin].push(plant)
            plots.push(plant)
        }
        maxGap=Math.max(maxGap,a.spacing)
    })
    return plots
}
