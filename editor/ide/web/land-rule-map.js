import {compileFilter} from './land-filter.js'
import {coord,height,index,normal} from './land-grid.js'
import {scatter} from './land-scatter.js'

/** Cache triangle heights and nearest surface normals for repeated graph previews. */
export function makeMap(g,canvas){
    const n=Math.min(256,Math.max(128,g.cells))
    const ctx=canvas.getContext('2d')
    canvas.width=canvas.height=n*2
    const off=document.createElement('canvas')
    off.width=off.height=n
    const field=off.getContext('2d'),buffer=field.createImageData(n,n)
    const xy=new Float64Array(n),levels=new Float64Array(n*n),up=levels.slice(),shade=levels.slice()
    const indices=new Uint32Array(n*n)
    for(let i=0;i<n;i++)xy[i]=((i+.5)/n-.5)*g.span
    for(let i=0;i<n*n;i++){
        const x=xy[i%n],z=xy[Math.floor(i/n)]
        levels[i]=height(g,x,z)
        const [a,b,c]=normal(g,Math.round(coord(g,x)),Math.round(coord(g,z)))
        up[i]=b
        shade[i]=.42+.58*Math.max(0,(b-a*.64-c*.57)*.76)
        indices[i]=index(g,x,z)
    }

    /** The output map includes hard exclusions. Dots always show accepted instances. */
    return (data,layer,preview)=>{
        const row=data.scatter[layer]
        const rule=row.filter&&compileFilter(row.filter,data,g,preview)
        const limit=Math.cos(row.slope*Math.PI/180)
        const pixels=buffer.data
        for(let i=0;i<levels.length;i++){
            const y=levels[i],x=xy[i%n],z=xy[Math.floor(i/n)],k=indices[i]
            let w=rule?rule(x,z,y,up[i],k):1
            if(!preview)w*=y<row.low||y>row.high||up[i]<limit?0:g.density[k]/255
            const s=shade[i],v=Math.min(1,w*2),top=Math.max(0,w*2-1)
            pixels[i*4]=(27+12*v+171*top)*s
            pixels[i*4+1]=(38+120*v+77*top)*s
            pixels[i*4+2]=(47+97*v-4*top)*s
            pixels[i*4+3]=255
        }
        field.putImageData(buffer,0,0)
        ctx.drawImage(off,0,0,n*2,n*2)
        ctx.beginPath()
        const points=scatter({...data,scatter:data.scatter.slice(0,layer+1)},g).filter(p=>p.layer===layer)
        for(const p of points){
            const x=n*2*(p.x/g.span+.5),z=n*2*(p.z/g.span+.5)
            ctx.moveTo(x+n*.011,z)
            ctx.arc(x,z,n*.011,0,Math.PI*2)
        }
        ctx.strokeStyle='#132329bf'
        ctx.lineWidth=n*.012
        ctx.stroke()
        ctx.fillStyle='#fff'
        ctx.fill()
        return points.length
    }
}
