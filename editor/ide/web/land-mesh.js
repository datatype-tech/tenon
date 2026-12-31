import {normal,ground} from './land-grid.js'
import {cellSurface} from './land-surface.js'

export const stride=12
const edge=[.094,.059,.036]
const ring=Array.from({length:8},(_,i)=>[Math.cos(Math.PI*i/4),Math.sin(Math.PI*i/4)])
const axes=[[0,1,2],[1,2,0],[2,0,1]]

/** Build indexed terrain, a cutaway around the outside and lightweight placement
 * silhouettes. Shapes use the exact layer transform, including nonuniform scale.
 */
export function geometry(data,g,plots,water=data.water){
    const n=g.cells,s=n+1,span=g.span
    const values=new Float32Array((s*s+8*s+80*plots.length+4)*stride)
    const indices=new Uint32Array(n*n*6+24*n+384*plots.length+6)
    let j=0,count=0
    function add(x,y,z,normal,rgb,density=-1){
        values[j++]=x;values[j++]=y;values[j++]=z
        for(let k=0;k<3;k++)values[j++]=normal[k]
        for(let k=0;k<3;k++)values[j++]=rgb[k]
        values[j++]=density
        values[j++]=rgb[3]??.7
        values[j++]=rgb[4]??0
    }
    function quad(a,b,c,d){
        indices[count++]=a;indices[count++]=b;indices[count++]=c
        indices[count++]=a;indices[count++]=c;indices[count++]=d
    }
    for(let z=0;z<s;z++)for(let x=0;x<s;x++){
        const k=z*s+x,rgb=cellSurface(data,g,Math.min(n-1,x),Math.min(n-1,z))
        add(ground(g,x),g.y[k],ground(g,z),normal(g,x,z),rgb,g.density[k]/255)
        if(z<n&&x<n)quad(k,k+s,k+s+1,k+1)
    }
    const surface=count
    const bottom=g.low-span*.035
    for(const [a,b] of [[0,1],[0,-1],[1,0],[-1,0]])for(let i=0;i<=n;i++){
        const k=j/stride,norm=[a,0,b]
        const x=a===0?i:a<0?0:n,z=b===0?i:b<0?0:n
        add(ground(g,x),Math.max(water?.height??g.low,g.y[z*s+x]),ground(g,z),norm,edge)
        add(ground(g,x),bottom,ground(g,z),norm,edge)
        if(i>0)quad(k-2,k-1,k+1,k)
    }
    if(water){
        const k=j/stride
        for(const [a,b] of [[-1,-1],[-1,1],[1,1],[1,-1]])
            add(a*span*.5,water.height,b*span*.5,[0,1,0],water.color,-2)
        quad(k,k+1,k+2,k+3)
    }
    const field=count
    for(const p of plots){
        const {style,color}=data.scatter[p.layer],m=p.matrix
        const unit=p.size.map(s=>1/(s*s))
        function point(x,y,z,n,c){
            const a=n[0]*unit[0],b=n[1]*unit[1],d=n[2]*unit[2]
            const pos=i=>m[i]*x+m[i+1]*y+m[i+2]*z+m[i+3]
            const dir=i=>m[i]*a+m[i+1]*b+m[i+2]*d
            add(pos(0),pos(4),pos(8),[dir(0),dir(4),dir(8)],c)
        }
        function shape(y,r,h,c,round){
            const bands=round?4:1
            for(let row=0;row<=bands;row++){
                const t=row*Math.PI/bands
                const radius=round?Math.sin(t):1,v=round?-Math.cos(t):2*row-1
                for(const [x,z] of ring)point(r*x*radius,y+v*h,r*z*radius,
                    [x*radius/r,round?v/h:0,z*radius/r],c)
                if(!row)continue
                for(let i=0;i<8;i++){
                    const a=j/stride-16+i,b=j/stride-16+(i+1)%8
                    quad(a,b,b+8,a+8)
                }
            }
            if(round)return
            for(const sign of [-1,1]){
                const first=j/stride
                for(const [x,z] of ring)point(x*r,y+sign*h,z*r,[0,sign,0],c)
                for(let i=1;i<=6;i++){
                    indices[count++]=first;indices[count++]=first+i;indices[count++]=first+i+1
                }
            }
        }
        if(style==='tree'){
            shape(.24,.07,.28,[.13,.055,.026],false)
            shape(.64,.5,.39,color,true)
        }else if(style==='rock')shape(.18,.5,.5,color,true)
        else if(style==='column')shape(.5,.5,.5,color,false)
        else for(const [axis,u,v] of axes)for(const sign of [-1,1]){
            const n=[0,0,0],k=j/stride
            n[axis]=sign
            for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
                const p=[...n]
                p[u]=a;p[v]=b
                point(p[0]/2,p[1]/2+.5,p[2]/2,n,style==='model'?[.25,.59,.86]:color)
            }
            quad(k,k+1,k+2,k+3)
        }
    }
    return {vertices:values.subarray(0,j),indices:indices.subarray(0,count),field,surface,count}
}
