import {palette} from './land-data.js'
import {clamp} from './land-grid.js'

export const byte=x=>clamp(Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055)),0,255)
export const rgb=v=>'#'+v.map(c=>byte(c).toString(16).padStart(2,'0')).join('')
export const linear=s=>s.slice(1).match(/../g).map(k=>{
    const x=parseInt(k,16)/255
    return +(x<.04045?x/12.92:((x+.055)/1.055)**2.4).toFixed(6)
})

/** Each texel uses all four surrounding vertices, including boundary vertices. */
export function cellSurface(data,g,x,z){
    const p=data.surface??palette,i=z*(g.cells+1)+x,j=i+g.cells+1
    if(!data.surface)return [.6,.6,.6,.7,0]
    const a=g.y[i],b=g.y[i+1],c=g.y[j],d=g.y[j+1]
    const k=g.cells/(2*g.span),dx=(a-b+c-d)*k,dz=(a+b-c-d)*k
    const low=Math.cos(p.start*Math.PI/180),high=Math.cos(p.end*Math.PI/180)
    const u=clamp((low-1/Math.sqrt(1+dx*dx+dz*dz))/(low-high),0,1)
    const weight=u*u*(3-2*u)
    const sum=v=>v[i]+v[i+1]+v[j]+v[j+1]
    const mask=sum(g.paint)/1020,track=sum(g.paths)*.25
    const out=[0,0,0,.7,0]
    for(let ch=0;ch<3;ch++){
        const color=p.ground[ch]*(1-weight)+p.stone[ch]*weight
        out[ch]=color*(1-mask)+p.brush[ch]*mask
    }
    for(let index=0;index<(p.layers?.length??0);index++){
        const item=p.layers[index]
        if(!item.visible||item.opacity===0)continue
        const alpha=sum(g.layers[index])*item.opacity/1020
        if(!alpha)continue
        for(let ch=0;ch<3;ch++)out[ch]=out[ch]*(1-alpha)+alpha*item.color[ch]
        out[3]=out[3]*(1-alpha)+alpha*item.roughness
        out[4]=out[4]*(1-alpha)+alpha*item.metallic
    }
    for(let ch=0;ch<3;ch++)out[ch]=out[ch]*(1-track)+p.path[ch]*track
    out[3]=out[3]*(1-track)+.7*track
    out[4]*=1-track
    return out
}

/** Return linear RGB for color pickers and terrain probes. */
export const cellColor=(data,g,x,z)=>cellSurface(data,g,x,z).slice(0,3)
