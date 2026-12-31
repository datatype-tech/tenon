/** Debug overlay in the authored camera. The shape follows exactly the local
 * unit supports used by navigation/obstacles.bid, including scaled caps. */
import {tr,$,state as S,setting,span,on} from './core.js'
import {oriented} from './axis-math.js'
import {defaults} from './fields.js'

const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const unit=v=>v.map(n=>n/Math.hypot(...v))

function projector(camera,width,height){
    const f=unit(sub(camera.target,camera.eye)),r=unit(cross(f,camera.up)),u=cross(r,f)
    const ortho=camera.orthoHeight,zoom=height/(ortho>0?ortho:2*Math.tan(camera.fov*Math.PI/360))
    return p=>{
        const v=sub(p,camera.eye),z=dot(v,f)
        if(!(z>1e-5))return
        const k=ortho>0?zoom:zoom/z
        return [width/2+dot(v,r)*k,height/2-dot(v,u)*k]
    }
}

function transform(o,parent){
    const axes=oriented(o.rot).axes
    return point=>{
        const n=point.map((v,i)=>(o.collider_offset[i]+o.collider_size[i]*v)*o.size[i])
        const local=o.pos.map((x,j)=>x+n[0]*axes[0][j]+n[1]*axes[1][j]+n[2]*axes[2][j])
        return [0,4,8].map(i=>dot(local,parent.slice(i,i+3))+parent[i+3])
    }
}

function lines(kind) {
    const paths=[]
    const circle=point=>paths.push(Array.from({length:65},(_,i)=>point(
        .5*Math.cos(i*Math.PI/32),.5*Math.sin(i*Math.PI/32))))
    if(kind==='box'){
        for(const a of [-.5,.5])for(const b of [-.5,.5]){
            for(let i=0;i<3;i++)paths.push([-.5,.5].map(t=>[[t,a,b],[a,t,b],[a,b,t]][i]))
        }
    }else if(kind==='sphere'){
        for(let i=0;i<3;i++)circle((a,b)=>[[a,0,b],[a,b,0],[0,b,a]][i])
    }else if(kind==='capsule'||kind==='cylinder'){
        const h=kind==='capsule'?.25:.5
        for(const sign of [-1,1]){
            circle((x,z)=>[x,sign*h,z])
            for(let i=0;i<2;i++){
                const at=(r,y)=>i?[r,y,0]:[0,y,r]
                paths.push([at(sign*.5,h),at(sign*.5,-h)])
                if(kind==='capsule')paths.push(Array.from({length:33},(_,k)=>
                    at(.5*Math.cos(k*Math.PI/32),sign*h*(1+Math.sin(k*Math.PI/32)))))
            }
        }
    }
    return paths
}
const shapes=Object.fromEntries(['box','sphere','cylinder','capsule'].map(k=>[k,lines(k)]))

let open,overlay,frame
function redraw(){
    frame=0
    overlay.replaceChildren()
    const view=S.scene,t=S.tab
    if(!open||!view||t?.path!==view.path||t.mode==='source')return
    const {width,height}=$('frame').getBoundingClientRect()
    if(!(width>0&&height>0))return
    const point=projector(view.model.camera,width,height)
    for(const name of view.selection){
        const obj=view.byName.get(name),parent=view.handles.get(obj?.parent)
        if(!parent)continue
        const o={...defaults(obj,view.model.camera,true),...t.fields?.get(name)}
        if(!Object.hasOwn(shapes,o.collider)||!o.collider_size.every(n=>n>0))continue
        if(![o.pos,o.size,o.rot,o.collider_size,o.collider_offset].every(p=>p?.every(Number.isFinite)))continue
        const world=transform(o,parent.world)
        let path=''
        for(const stroke of shapes[o.collider]){
            let start=true
            for(const v of stroke){
                const p=point(world(v))
                if(!p||!p.every(Number.isFinite)){start=true;continue}
                path+=(start?'M':'L')+p[0].toFixed(2)+' '+p[1].toFixed(2)
                start=false
            }
        }
        if(!path)continue
        const line=document.createElementNS(overlay.namespaceURI,'path')
        line.dataset.entity=name
        line.setAttribute('d',path)
        overlay.append(line)
    }
}
function schedule(){frame||=requestAnimationFrame(redraw)}

export function proxyGroup(root,group){
    const body=group(root,'Route',tr('导航碰撞体','Nav collider'),tr('局部','Local'))
    const section=body.parentElement
    section.classList.add('proxy-settings')
    section.open=open
    section.ontoggle=()=>{
        if(!section.isConnected)return
        open=section.open;setting('colliders',open);schedule()
    }
    body.append(span(tr('只影响静态导航。尺寸和偏移会跟随实体变换。','Affects static navigation only. Size and offset follow the entity transform.'),'muted small'))
    return body
}

export function enableProxies(){
    open=!!setting('colliders')
    overlay=document.createElementNS('http://www.w3.org/2000/svg','svg')
    overlay.id='navigation-proxies'
    $('frame').append(overlay)
    for(const key of ['fields','select','scene','active'])on(key,schedule)
    new ResizeObserver(schedule).observe($('frame'))
}
