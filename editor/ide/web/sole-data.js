/** Shoe coordinates are metres, measured right and forward from the ankle. */
export const maxProbes=16
const layout=Symbol('probe layout')

/** Validate the same separation and projected area limits as the runtime. */
export function validOutline(points){
    if(!Array.isArray(points)||points.length<3||points.length>maxProbes)return false
    let area=0
    for(const [i,row] of points.entries()){
        if(!Array.isArray(row)||row.length!==2||row.some(n=>!Number.isFinite(n)||Math.abs(n)>.5))return false
        const [u,v]=row
        for(let j=0;j<i;j++){
            const dx=u-points[j][0],dz=v-points[j][1]
            if(dx*dx+dz*dz<1e-6)return false
            const cross=dx*(v-points[0][1])-dz*(u-points[0][0])
            area=Math.max(area,Math.abs(cross))
        }
    }
    return area>=1e-6
}

export const coordinate=x=>Math.max(-.5,Math.min(.5,Math.round(x*10000)/10000))

/** Seed a six-point rim using the existing shoe size, including narrow shoes. */
export function initialOutline({toe=.16,heel=.07,width=.10}={}){
    const r=width/2
    return [[-r,-heel],[-r,toe*.72],[-r*.55,toe],[r*.55,toe],[r,toe*.72],[r,-heel]]
        .map(p=>p.map(coordinate))
}

/** Keep recorded heights attached to their layout. An incompatible edit suspends
 * the segment's contacts until the author restores that configuration.
 */
export function compatible(surface,sole){
    if(!surface?.heights)return surface
    if(!sole||surface.heights.length!==(sole.points?.length??5))return
    if((surface[layout]??false)!==!!sole.points)return
    return surface
}

export function edge(sole){
    const points=sole.points
    if(!points)return {id:4,heights:[0,.06,.06,0,0]}
    const levels=points.map(p=>p[1])
    const mid=(Math.min(...levels)+Math.max(...levels))/2
    return {id:4,[layout]:true,heights:levels.map(z=>z>mid ? .06 : 0)}
}
