import {traceTrails} from './land-trails.js'

export const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x))
export const coord=(g,x)=>clamp((x/g.span+.5)*g.cells,0,g.cells)
export const ground=(g,x)=>g.span*(x/g.cells-.5)
const at=(g,x,z)=>z*(g.cells+1)+x
export const index=(g,x,z)=>at(g,Math.round(coord(g,x)),Math.round(coord(g,z)))
const hex=(v,n)=>v.toString(16).padStart(n,'0')

/** Keep the raw field separate from paths so that moving a road is reversible. */
export function decode(data,emptyLayers=false){
    const {cells,span,relief,base}=data,n=cells+1
    const y=new Float64Array(n*n).fill(base)
    const density=new Uint8Array(n*n).fill(255),paint=new Uint8Array(n*n)
    if(data.heights)for(let z=0;z<n;z++){
        const row=data.heights[z]
        for(let x=0;x<n;x++)y[z*n+x]=base+(parseInt(row.slice(x*4,x*4+4),16)-32768)*relief/32768
    }
    if(data.density)for(let z=0;z<n;z++){
        const row=data.density[z]
        for(let x=0;x<n;x++)density[z*n+x]=parseInt(row.slice(x*2,x*2+2),16)
    }
    if(data.paint)for(let z=0;z<n;z++){
        const row=data.paint[z]
        for(let x=0;x<n;x++)paint[z*n+x]=parseInt(row.slice(x*2,x*2+2),16)
    }
    const layers=(data.surface?.layers??[]).map(({mask})=>{
        const pixels=new Uint8Array(n*n)
        if(mask&&!emptyLayers)for(let z=0;z<n;z++){
            const row=mask[z]
            for(let x=0;x<n;x++)pixels[z*n+x]=parseInt(row.slice(2*x,2*x+2),16)
        }
        return pixels
    })
    return {cells,span,y,density,paint,layers}
}
export function raster(data,input=decode(data)){
    const grid={...input,y:input.y.slice(),density:input.density.slice(),paths:new Float64Array(input.y.length)}
    traceTrails(data,grid)
    let low=Infinity,high=-Infinity
    for(const h of grid.y){low=Math.min(low,h);high=Math.max(high,h)}
    return {...grid,low,high}
}

/** Quantize once per completed brush stroke. */
export function storeGrid(data,g){
    const n=g.cells+1
    data.cells=g.cells
    const heights=[],density=[],paint=[]
    let flat=true,full=true,bare=true
    for(let z=0;z<n;z++){
        let row='',mask='',color=''
        for(let x=0;x<n;x++){
            const i=z*n+x
            const h=clamp(Math.round(32768+(g.y[i]-data.base)*32768/data.relief),0,65535)
            if(h!==32768)flat=false
            if(g.density[i]!==255)full=false
            row+=hex(h,4)
            mask+=hex(g.density[i],2)
            if(g.paint[i])bare=false
            color+=hex(g.paint[i],2)
        }
        heights.push(row)
        density.push(mask)
        paint.push(color)
    }
    for(const [i,pixels] of (g.layers??[]).entries()){
        const item=data.surface.layers[i]
        if(!pixels.some(Boolean)){delete item.mask;continue}
        item.mask=Array.from({length:n},(_,z)=>{
            let row=''
            for(let x=0;x<n;x++)row+=hex(pixels[z*n+x],2)
            return row
        })
    }
    if(bare)delete data.paint
    else data.paint=paint
    if(flat)delete data.heights
    else data.heights=heights
    if(full)delete data.density
    else data.density=density
}

export function normal(g,x,z){
    const n=g.cells,a=Math.max(x-1,0),b=Math.min(x+1,n),p=Math.max(z-1,0),q=Math.min(z+1,n)
    const u=(g.y[at(g,a,z)]-g.y[at(g,b,z)])*n/(g.span*(b-a))
    const v=(g.y[at(g,x,p)]-g.y[at(g,x,q)])*n/(g.span*(q-p))
    const inv=1/Math.sqrt(u*u+1+v*v)
    return [u*inv,inv,v*inv]
}

/** Interpolate across the same two triangles as the finest resident mesh. */
export function height(g,x,z){
    const u=coord(g,x),v=coord(g,z),i=Math.min(Math.floor(u),g.cells-1),j=Math.min(Math.floor(v),g.cells-1)
    const a=u-i,b=v-j,k=at(g,i,j),m=k+g.cells+2,s=g.y
    return a>b?s[k]*(1-a)+(a-b)*s[k+1]+b*s[m]:s[k]*(1-b)+(b-a)*s[m-1]+a*s[m]
}

export function position(g,x,z){
    return {height:height(g,x,z),normal:normal(g,Math.round(coord(g,x)),Math.round(coord(g,z))),
        density:g.density[index(g,x,z)]}
}

export function resize(data,cells){
    const g=decode(data),out=decode({...data,cells,heights:undefined,density:undefined,paint:undefined},true)
    for(let z=0;z<=cells;z++)for(let x=0;x<=cells;x++){
        const i=at(out,x,z),u=ground(out,x),v=ground(out,z)
        out.y[i]=height(g,u,v)
        out.density[i]=g.density[index(g,u,v)]
        out.paint[i]=g.paint[index(g,u,v)]
        const fx=x*g.cells/cells,fz=z*g.cells/cells
        const left=Math.min(g.cells-1,Math.floor(fx)),top=Math.min(g.cells-1,Math.floor(fz))
        const a=fx-left,b=fz-top,k=at(g,left,top),j=k+g.cells+1
        for(const [id,w] of g.layers.entries()){
            const lo=w[k]*(1-a)+w[k+1]*a,hi=w[j]*(1-a)+w[j+1]*a
            out.layers[id][i]=Math.round(lo*(1-b)+hi*b)
        }
    }
    storeGrid(data,out)
}
