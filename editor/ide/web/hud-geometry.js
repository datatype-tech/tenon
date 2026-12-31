import {position,at,rounded} from './hud-data.js'

/** Drag from the initial rectangle, never the last rounded mouse position.
 * A dimension change on a right/bottom anchored box also updates the offset. */
function nearest(value,points,span,distance){
    let amount=distance,guide=null
    for(const p of points){
        const delta=p-value
        if(Math.abs(delta)<Math.abs(amount)){amount=delta;guide=p}
    }
    return {value:guide===null?Math.round(value/span)*span:guide,guide}
}
function goals(widgets,exclude,screen,dim){
    const values=[0,screen[dim]/2,screen[dim]]
    const key=dim?'y':'x',length=dim?'h':'w'
    for(const other of widgets){
        if(other.id===exclude||other.hidden)continue
        const p=position(other,screen)[key]
        values.push(p,p+other[length]*.5,p+other[length])
    }
    return values
}
function axis(w,screen,widgets,dim,nudge,lo,hi,snap,zoom){
    const points=snap?goals(widgets,w.id,screen,dim):[]
    const unit=snap?1:.1,threshold=3.2/zoom
    const start=position(w,screen)[dim?'y':'x'],length=dim?w.h:w.w
    const limit=v=>Math.min(4096,Math.max(1,rounded(v)))
    if(lo){
        const n=nearest(start+nudge,points,unit,threshold)
        const length2=limit(start+length-n.value)
        return [start+length-length2,length2,n.guide]
    }
    if(hi){
        const n=nearest(start+length+nudge,points,unit,threshold)
        return [start,limit(n.value-start),n.guide]
    }
    let shift=null,guide=null
    for(const delta of [0,length*.5,length]){
        const origin=start+nudge+delta
        const n=nearest(origin,points,unit,threshold)
        if(n.guide!=null&&(shift===null||Math.abs(n.value-origin)<Math.abs(shift))){
            shift=n.value-origin;guide=n.guide
        }
    }
    return [shift===null?Math.round((start+nudge)/unit)*unit:start+nudge+shift,length,guide]
}
export function transform(w,screen,widgets,edge,dx,dy,snap,zoom){
    const [x,width,gx]=edge&&!/[ew]/.test(edge)?[position(w,screen).x,w.w,null]:
        axis(w,screen,widgets,0,dx,edge.includes('w'),edge.includes('e'),snap,zoom)
    const [y,height,gy]=edge&&!/[ns]/.test(edge)?[position(w,screen).y,w.h,null]:
        axis(w,screen,widgets,1,dy,edge.includes('n'),edge.includes('s'),snap,zoom)
    return {widget:at({...w,w:width,h:height},screen,x,y),gx,gy}
}

/** Ignore half-cent rounding at fractional viewports, and intentional
 * full-bleed locked backdrops such as the title screen's scrim. */
export function outside(w,screen){
    const [width,height]=screen,{x,y}=position(w,screen)
    const right=x+w.w-width,bottom=y+w.h-height
    if(w.hidden||w.opacity===0)return false
    if(w.locked&&w.type==='box'&&x<=0&&y<=0&&right>=0&&bottom>=0)return false
    return Math.min(x,y,-right,-bottom)<-.006
}
export function bringInside(w,screen){
    const [width,height]=screen,{x,y}=position(w,screen)
    w.w=Math.min(w.w,width);w.h=Math.min(w.h,Math.floor(height*100)/100)
    return at(w,screen,Math.max(0,Math.min(width-w.w,x)),Math.max(0,Math.min(height-w.h,y)))
}
