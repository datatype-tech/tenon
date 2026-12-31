import {tr} from './project-language.js'
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))

/** Sample uniform Catmull-Rom segments exactly as the level loader does. */
export function curve({points,closed}){
    const n=points.length,get=i=>points[closed?(i+n)%n:clamp(i,0,n-1)]
    const path=[[...points[0]]]
    for(let i=0;i<(closed?n:n-1);i++){
        const a=get(i-1),b=get(i),c=get(i+1),d=get(i+2)
        for(let j=1;j<=8;j++){
            const t=j/8
            path.push(b.map((v,k)=>v+.5*t*(c[k]-a[k]+t*(2*a[k]-5*v+4*c[k]-d[k]+t*(3*(v-c[k])-a[k]+d[k])))))
        }
    }
    return path
}

/** Walk only the bounding boxes intersected by the paths. A call without a grid
 * validates the same work budget before any interactive or batch operation.
 * @param data Landscape parameters and normalized path settings.
 * @param grid Optional destination, updated in path order.
 */
export function traceTrails(data,grid){
    const n=data.cells,scale=n/data.span,half=data.span*.5
    let budget=4000000
    if(!data.trails.length)return
    const count=(n+1)**2
    const best=grid&&new Float64Array(count),height=grid&&new Float64Array(count)
    for(const t of data.trails){
        const points=curve(t),r=t.width*.5,edge=r+t.feather
        best?.fill(Infinity)
        for(let j=1;j<points.length;j++){
            const a=points[j-1],b=points[j]
            const lo=k=>Math.trunc(Math.max(0,(Math.min(a[k],b[k])-edge+half)*scale))
            const hi=k=>Math.trunc(Math.min(n,(Math.max(a[k],b[k])+edge+half)*scale+1))
            const x0=lo(0),x1=hi(0),z0=lo(2),z1=hi(2)
            if(x0>x1||z0>z1)continue
            budget-=(x1-x0+1)*(z1-z0+1)
            if(budget<0)throw Error(tr('路径计算量超限，请缩小宽度、羽化或减少控制点','Path cost too high. Reduce width, feather or control points'))
            if(!grid)continue
            const dx=b[0]-a[0],dz=b[2]-a[2],norm=Math.max(1e-16,dx*dx+dz*dz)
            for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
                const u=x/scale-half-a[0],v=z/scale-half-a[2]
                const p=clamp((dx*u+dz*v)/norm,0,1)
                const d=(u-p*dx)**2+(v-p*dz)**2,index=z*(n+1)+x
                if(d>=best[index])continue
                best[index]=d
                height[index]=a[1]+(b[1]-a[1])*p
            }
        }
        if(!grid)continue
        for(let i=0;i<count;i++){
            const d=Math.sqrt(best[i])
            if(d>edge)continue
            const u=d<=r?1:(edge-d)/t.feather,blend=u*u*(3-2*u)
            const h=clamp(height[i],data.base-data.relief,data.base+data.relief)
            if(t.mode==='grade'){
                grid.y[i]=grid.y[i]*(1-blend)+h*blend
                grid.paths[i]=grid.paths[i]*(1-blend)+blend
            }
            grid.density[i]=Math.round(grid.density[i]*(1-blend))
        }
    }
}
