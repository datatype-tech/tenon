import {srgb} from './surface-library.js'
import {pins,patterns,sources} from './paint-schema.js'

const unit=x=>Math.min(Math.max(x,0),1)
const fract=x=>x-Math.floor(x)
const grey=x=>[x,x,x]
const smooth=x=>unit(x)**2*(3-2*unit(x))
const mix=(a,b,t)=>a+(b-a)*unit(t)
const TAU=Math.PI*2

/** Repeat the integer lattice from paint_pattern.c so negative UVs tile the same way. */
function lattice(x,y,n,seed){
    let k=Math.imul((x%n+n)%n,0x8da6b343)^Math.imul((y%n+n)%n,0xd8163841)^seed
    k=Math.imul(k^k>>>16,0x7feb352d)
    k=Math.imul(k^k>>>15,0x846ca68b)
    return ((k^k>>>16)>>>8)/16777216
}
function field(op,[u,v],n){
    const i=Math.floor(u*n),j=Math.floor(v*n),x=u*n-i,y=v*n-j
    if(op==='checker')return (i^j)&1
    if(op==='wave')return .5+.5*Math.sin(TAU*x)
    if(op==='radial')return unit(2*Math.hypot(x-.5,y-.5))
    if(op==='noise'){
        const row=j=>mix(lattice(i,j,n,19),lattice(i+1,j,n,19),smooth(x))
        return mix(row(j),row(j+1),smooth(y))
    }
    let d=1
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
        const dx=a+lattice(i+a,j+b,n,7)-x,dy=b+lattice(i+a,j+b,n,29)-y
        d=Math.min(d,dx*dx+dy*dy)
    }
    return Math.sqrt(d)
}

function sample(n,regs,u,v){
    const a=regs.get(n.a),b=regs.get(n.b),c=regs.get(n.c),p=n.value
    switch(n.op){
        case 'color':return [...p]
        case 'value':return grey(p)
        case 'uv':return [u,v,0]
        case 'tile':return a.map(x=>x*p)
        case 'offset':return a.map((x,i)=>x+p[i])
        case 'rotate':{
            const x=a[0]-.5,y=a[1]-.5,t=TAU*p/360
            return [x*Math.cos(t)-y*Math.sin(t)+.5,x*Math.sin(t)+y*Math.cos(t)+.5,a[2]]
        }
        case 'mix':return a.map((x,i)=>mix(x,b[i],c[0]))
        case 'add':return a.map((x,i)=>x+b[i])
        case 'subtract':return a.map((x,i)=>x-b[i])
        case 'multiply':return a.map((x,i)=>x*b[i])
        case 'min':return a.map((x,i)=>Math.min(x,b[i]))
        case 'max':return a.map((x,i)=>Math.max(x,b[i]))
        case 'red':return grey(a[0])
        case 'green':return grey(a[1])
        case 'blue':return grey(a[2])
        case 'compose':return [a[0],b[0],c[0]]
        case 'invert':return a.map(x=>1-x)
        case 'clamp':return a.map(unit)
        case 'fract':return a.map(fract)
        case 'smooth':return a.map(smooth)
        case 'power':return a.map(x=>unit(x)**p)
    }
    if(patterns.includes(n.op))return grey(field(n.op,a,p))
}

/** Tiny flat thumbnails for procedural nodes. Static images and their dependents are inspected
 * with the real renderer to avoid drawing a substitute image while the document loads. */
export function swatches(order,side=40){
    const images=new Map(),regs=new Map(),preview=[]
    for(const n of order){
        if(sources[n.op]||Object.keys(pins(n.op)).some(k=>!images.has(n[k])))continue
        images.set(n.id,new Uint8ClampedArray(side*side*4))
        preview.push(n)
    }
    for(let y=0;y<side;y++)for(let x=0;x<side;x++){
        const offset=(y*side+x)*4
        for(const n of preview){
            const values=sample(n,regs,(x+.5)/side,(y+.5)/side),pixels=images.get(n.id)
            for(let i=0;i<3;i++){
                values[i]=Math.max(-1024,Math.min(1024,values[i]))
                pixels[offset+i]=Math.round(255*srgb(unit(values[i])))
            }
            pixels[offset+3]=255
            regs.set(n.id,values)
        }
    }
    return images
}
