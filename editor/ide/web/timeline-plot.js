import {at,series} from './timeline-sample.js'

export const ink=['#fc8c79','#79dca9','#72aafa']
export const brief=v=>Math.abs(v)>=1e4||Math.abs(v)>0&&Math.abs(v)<.001?v.toExponential(1):String(+v.toFixed(3))
function svg(parent,tag,attributes,text){
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value)
    if(text!==undefined)node.textContent=text
    parent.append(node)
    return node
}
const position=(a,b,t)=>a+(b-a)*t
export function bounds(sets,channel){
    const values=sets.flat().map(k=>k.v)
    const min=Math.min(...values),max=Math.max(...values)
    const range=max-min||Math.max(Math.abs(min)*.33,.05)
    return [Math.max(channel.lo,min-range*.16),Math.min(channel.hi,max+range*.16)]
}
function grid(container,width,height,duration,min,max){
    const left=49,right=width-16,bottom=height-21,top=14
    const X=t=>left+t/duration*(right-left),Y=v=>bottom-(bottom-top)*(v-min)/(max-min)
    const step=Math.max(1,Math.min(6,Math.floor((bottom-top)/31)))
    const yLine=(v,stroke)=>svg(container,'line',{x1:left,x2:right,y1:Y(v),y2:Y(v),stroke})
    for(let i=0;i<=step;i++){
        const val=position(min,max,i/step)
        yLine(val,'#ffffff11')
        svg(container,'text',{x:left-8,y:Y(val)+3,'text-anchor':'end'},brief(val))
    }
    if(min<0&&max>0)yLine(0,'#ffffff2d')
    const count=Math.max(1,Math.floor((right-left)/78))
    const unit=10**Math.floor(Math.log10(duration/count))
    const tick=unit*[1,2,5,10].find(n=>unit*n>=duration/count)
    for(let i=0;i<=count&&tick*i<=duration;i++){
        const x=X(tick*i)
        svg(container,'line',{x1:x,x2:x,y1:top,y2:bottom,stroke:'#ffffff11'})
        svg(container,'text',{x,y:bottom+15,'text-anchor':'middle'},brief(tick*i)+'s')
    }
    return {X,Y,left,right,top,bottom,min,max}
}
function path(points,{X,Y,right}){
    const data=['M',X(0),Y(points[0].v),'H',X(points[0].t)]
    for(let i=1;i<points.length;i++){
        const b=points[i],a=points[i-1]
        if(b.mode==='step')data.push('H',X(b.t),'V',Y(b.v))
        else if(b.h){
            const [x1,y1,x2,y2]=b.h
            data.push('C',X(position(a.t,b.t,x1)),Y(position(a.v,b.v,y1)),
                X(position(a.t,b.t,x2)),Y(position(a.v,b.v,y2)),X(b.t),Y(b.v))
        }else data.push('L',X(b.t),Y(b.v))
    }
    data.push('H',right)
    return data.join(' ')
}
function handles(parent,{X,Y},a,b) {
    for(let i=0;i<2;i++){
        const p=i?b:a
        const x=X(position(a.t,b.t,b.h[2*i])),y=Y(position(a.v,b.v,b.h[2*i+1]))
        svg(parent,'line',{x1:X(p.t),y1:Y(p.v),x2:x,y2:y,stroke:'#ffedbc','stroke-dasharray':'4 2'})
        const grip=svg(parent,'g',{transform:'translate('+x+' '+y+')','data-control':i})
        svg(grip,'circle',{r:10,fill:'transparent'})
        svg(grip,'circle',{r:4,fill:'#272828',stroke:'#ffe6a7','stroke-width':1.6})
    }
}
export function curvesOf(lane,channel){
    return Array.from({length:channel.axes.length||1},(_,axis)=>series(lane,channel,axis))
}
export function paint(plot,style,width,height){
    const {sets,active,axis,range,lane,duration}=style
    const layer=document.createDocumentFragment()
    const layout=grid(layer,width,height,duration,...range)
    const {X,Y,left,right,bottom,top}=layout
    const hue=sets.length===3?ink[axis]:lane.kind==='look'?'#e4abff':'#ffb775'
    for(const [i,row] of sets.entries())if(i!==axis){
        svg(layer,'path',{d:path(row,layout),fill:'none',stroke:ink[i],opacity:.42,'stroke-width':1.3})
    }
    const points=sets[axis],line=path(points,layout)
    svg(layer,'path',{d:line+' L '+right+' '+bottom+' L '+left+' '+bottom+' Z',fill:hue,opacity:.055})
    svg(layer,'path',{d:line,fill:'none',stroke:hue,'stroke-width':2,'stroke-linejoin':'round'})
    const cursor=svg(layer,'g',{class:'curve-head','pointer-events':'none'})
    svg(cursor,'line',{x1:0,x2:0,y1:top-5,y2:bottom+3,stroke:'#ff7755'})
    const now=svg(cursor,'circle',{r:3.2,cx:0,fill:'#ff7755',stroke:'#18181e'})
    const draw=(p,i)=>{
        const mark=svg(layer,'g',{'data-curve-key':i,transform:'translate('+X(p.t)+' '+Y(p.v)+')'})
        svg(mark,'circle',{r:10,fill:'transparent'})
        svg(mark,'rect',{x:-4,y:-4,width:8,height:8,rx:1,transform:'rotate(45)',
            fill:i===active?'#fff0cb':'#202127',stroke:i===active?'#ff8b5c':hue,'stroke-width':1.6})
    }
    points.forEach((p,i)=>{if(i!==active)draw(p,i)})
    if(active>0&&points[active].mode==='bezier')handles(layer,layout,points[active-1],points[active])
    if(points[active])draw(points[active],active)
    plot.replaceChildren(layer)
    return {...layout,show(t){
        const value=at(points,t)
        cursor.setAttribute('transform','translate('+X(t)+' 0)')
        now.setAttribute('cy',Y(value))
        return value
    }}
}
