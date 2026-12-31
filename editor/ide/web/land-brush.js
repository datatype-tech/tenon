import {tr} from './project-language.js'
import {clamp,coord,ground,height,storeGrid} from './land-grid.js'
import {palette} from './land-data.js'

export const tools={
    orbit:['Orbit',tr('环绕','Orbit')],raise:['ArrowUp',tr('抬高','Raise')],lower:['ArrowDown',tr('压低','Lower')],smooth:['Brush',tr('平滑','Smooth')],
    level:['Minus',tr('整平','Flatten')],noise:['Activity',tr('扰动','Noise')],paint:['Palette',tr('涂色','Paint')],density:['Layers3',tr('密度','Density')],
    trails:['Route',tr('路径','Path')],walk:['Compass',tr('通行','Walk')]
}
export const painting=tool=>tool!=='orbit'&&tool!=='trails'&&tool!=='walk'
export const maskTool=tool=>tool==='paint'||tool==='density'

/** A stroke works on a private copy of the ungraded field. Spacing is measured along
 * the pointer path, so mouse event frequency does not affect the strength.
 */
export function stroke(data,source,brush,start,invert=false){
    const g={...source,y:source.y.slice(),density:source.density.slice(),paint:source.paint.slice()}
    const {power,softness,tool}=brush,n=g.cells,pitch=g.span/n
    const radius=clamp(brush.radius,pitch*.75,g.span),spacing=Math.max(pitch*.25,radius*.22)
    const target=brush.lock?brush.target:height(g,start[0],start[2])
    const sign=(invert?-1:1)*(tool==='lower'?-1:1)
    const opacity=clamp(power,0,1)
    const min=data.base-data.relief,max=data.base+data.relief*(32767/32768)
    const targetLayer=tool==='paint'&&brush.layer?data.surface?.layers?.findIndex(a=>a.name===brush.layer):-1
    if(tool==='paint'&&brush.layer){
        if(!(targetLayer>=0))throw Error(tr('请选择现有的材质层','Select an existing surface layer'))
        if(!data.surface.layers[targetLayer].visible)throw Error(tr('请先显示目标材质层','Show the target layer first'))
        g.layers=g.layers.slice()
        g.layers[targetLayer]=g.layers[targetLayer].slice()
    }
    const control=targetLayer>=0?g.layers[targetLayer]:maskTool(tool)?g[tool]:null
    const value=invert?255-brush.value:brush.value
    const old=tool==='smooth'?new Float64Array(g.y.length):null
    let last=start,offset=spacing,seed=brush.seed??47
    function dab(x,z){
        const a=coord(g,x),b=coord(g,z),r=radius/pitch
        const x0=Math.max(0,Math.ceil(a-r)),x1=Math.min(n,Math.floor(a+r))
        const z0=Math.max(0,Math.ceil(b-r)),z1=Math.min(n,Math.floor(b+r))
        if(old)for(let j=Math.max(z0-1,0);j<=Math.min(z1+1,n);j++){
            const i=j*(n+1),start=i+Math.max(x0-1,0)
            old.set(g.y.subarray(start,i+Math.min(x1+2,n+1)),start)
        }
        for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
            const d=((i-a)**2+(j-b)**2)/(r*r)
            if(d>1)continue
            const t=softness===0?1:clamp((1-Math.sqrt(d))/softness,0,1)
            const k=j*(n+1)+i,w=t*t*(3-2*t)*opacity
            if(control){
                control[k]=Math.round(control[k]*(1-w)+value*w)
                continue
            }
            const y=g.y[k]
            let delta
            if(old){
                const l=i?k-1:k,h=i<n?k+1:k,p=j?k-n-1:k,q=j<n?k+n+1:k
                delta=(old[l]+old[h]+old[p]+old[q])*.25-y
            }else if(tool==='level')delta=target-y
            else if(tool==='noise'){
                seed=seed*48271%2147483647
                delta=(seed/2147483647-.5)*radius*.32
            }else delta=sign*radius*.16
            g.y[k]=clamp(y+delta*w,min,max)
        }
    }
    dab(start[0],start[2])
    function move(p){
        const dx=p[0]-last[0],dz=p[2]-last[2],length=Math.hypot(dx,dz)
        if(!length)return
        while(offset<=length){
            const u=offset/length
            dab(last[0]+u*dx,last[2]+u*dz)
            offset+=spacing
        }
        offset-=length
        last=p
    }
    function commit(next){
        if(tool==='paint'&&!next.surface)next.surface=structuredClone(palette)
        storeGrid(next,g)
    }
    return {grid:g,move,commit}
}

/** Start a road on the existing surface, slightly off the grid edge. */
export function newTrail(g){
    const points=[.15,.5,.85].map(k=>{
        const x=ground(g,g.cells*k)
        return [x,height(g,x,0),0]
    })
    return {mode:'grade',closed:false,width:g.span*.055,feather:g.span*.025,points}
}
