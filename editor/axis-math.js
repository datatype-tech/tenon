/** TML uses parent * translation * Rz * Ry * Rx * scale, in degrees.
 * A rotation handle varies one Euler component. Its plane therefore uses
 * only the rotations to its left. A scale handle uses all three rotations. */
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit=a=>{const n=Math.hypot(...a);return a.map(x=>x/n)}
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const basis=[[1,0,0],[0,1,0],[0,0,1]]

export function oriented(rotation) {
    const [x,y,z]=rotation.map(a=>a*Math.PI/180)
    const cx=Math.cos(x),sx=Math.sin(x),cy=Math.cos(y),sy=Math.sin(y),cz=Math.cos(z),sz=Math.sin(z)
    const rotZ=([a,b,c])=>[cz*a-sz*b,sz*a+cz*b,c]
    const rotY=([a,b,c])=>rotZ([cy*a+sy*c,b,cy*c-sy*a])
    const rotX=([a,b,c])=>rotY([a,cx*b-sx*c,sx*b+cx*c])
    return {axes:basis.map(rotX),rings:[
        [rotY(basis[1]),rotY(basis[2])],[basis[2],rotZ(basis[0])],[basis[0],basis[1]]]}
}

function line({x,y,k}) {
    const rate=Math.hypot(x,y)
    if(!(rate>1e-6))return
    return {x:x/rate,y:y/rate,rate,k}
}

function ring(a,b,i,zoom) {
    /** Scale to a constant major radius in the image, and keep rings
     * edge-on to the view wide enough to drag with a finger. */
    const aa=a.x*a.x+a.y*a.y,bb=b.x*b.x+b.y*b.y,ab=a.x*b.x+a.y*b.y
    const length=Math.sqrt((aa+bb+Math.hypot(aa-bb,2*ab))/2)
    if(!(length>1e-6))return
    const det=a.x*b.y-b.x*a.y
    const sign=Math.sign(det)||1
    if(Math.abs(det)<length*length*.14){
        const [x,y]=[a.x,a.y]
        a.x+=sign*.15*b.y;a.y-=sign*.15*b.x
        b.x-=sign*.15*y;b.y+=sign*.15*x
    }
    const radius=Math.min((66-i*4)*zoom/length,.28/Math.hypot(a.k,b.k))
    const points=Array.from({length:96},(_,n)=>{
        const u=Math.cos(n*Math.PI/48)*radius,v=Math.sin(n*Math.PI/48)*radius
        const k=1+a.k*u+b.k*v
        return [(a.x*u+b.x*v)/k,(a.y*u+b.y*v)/k]
    })
    const angle=(x,y)=>Math.atan2(sign*(a.x*y-a.y*x),sign*(b.y*x-b.x*y))
    return {path:'M'+points.map(p=>p.map(v=>v.toFixed(2)).join(' ')).join(' L')+'Z',
        angle,points}
}

/** Keep each letter clear of the other two rings, even at grazing angles. */
function labels(dirs) {
    const used=[]
    dirs.forEach((dir,i)=>{
        if(!dir)return
        let best=-Infinity
        for(let n=0;n<96;n+=3){
            const p=dir.points[n],radius=Math.hypot(...p)
            if(radius<10)continue
            const [x,y]=p.map(t=>t*(1+13/radius))
            const near=([a,b])=>(a-x)**2+(b-y)**2<120
            const conflict=used.some(near)||dirs.some(other=>other?.points.some(near))
            const score=[-x+.1*y,x+.25*y,-y-.37*x][i]-(conflict?200:0)
            if(score>best){best=score;dir.label=[x,y]}
        }
        dir.label??=dir.points[0]
        used.push(dir.label)
    })
}

export function projection(camera,box,parent,position,rotation,mode) {
    const f=unit(sub(camera.target,camera.eye)),r=unit(cross(f,camera.up)),u=cross(r,f)
    const vector=local=>[0,4,8].map(i=>dot(parent.slice(i,i+3),local))
    const world=vector(position).map((v,i)=>v+parent[i*4+3])
    const p=sub(world,camera.eye),depth=dot(p,f)
    if(!(depth>1e-6&&box.height>0))return
    const flat=camera.orthoHeight>0
    const scale=box.height/(flat?camera.orthoHeight:2*depth*Math.tan(camera.fov*Math.PI/360))
    const x=dot(p,r)*scale,y=-dot(p,u)*scale
    if(!Number.isFinite(x+y))return
    /** Offsets project to (x*t,y*t)/(1+k*t), including the change in depth. */
    const delta=local=>{
        const v=vector(local),k=flat?0:dot(v,f)/depth
        return {x:scale*dot(v,r)-x*k,y:-scale*dot(v,u)-y*k,k}
    }
    const room=Math.min(box.height/2-Math.abs(y),box.width/2-Math.abs(x))
    const zoom=Math.max(.6,Math.min(1,room/87))
    const dirs=mode==='rotate'?oriented(rotation).rings.map(([a,b],i)=>ring(delta(a),delta(b),i,zoom))
        :(mode==='scale'?oriented(rotation).axes:basis).map(axis=>{
            const offset=delta(axis),d=line(offset)
            return d&&d.rate>.025*scale*Math.hypot(...vector(axis))?d:null
        })
    if(mode==='rotate')labels(dirs)
    return {x:box.width/2+x,y:box.height/2+y,dirs}
}

export function dragValue(drag,dx,dy,snap) {
    const {mode,dir,base,i}=drag
    const value=base.slice(),travel=dir?dx*dir.x+dy*dir.y:0
    if(mode==='rotate'){
        const now=dir.angle(drag.lx+dx,drag.ly+dy)
        const change=now-drag.last
        drag.degrees+=Math.atan2(Math.sin(change),Math.cos(change))*180/Math.PI
        drag.last=now
        value[i]=base[i]+drag.degrees
        if(snap)value[i]=15*Math.round(value[i]/15)
    }else if(mode==='scale'){
        let factor=2**(Math.max(-960,Math.min(960,i===3?dx-dy:travel))/96)
        if(i===3&&snap)factor=Math.max(.1,Math.round(factor*10)/10)
        for(let n=0;n<3;n++)if(n===i||i===3){
            value[n]*=factor
            if(snap&&i!==3)value[n]=Math.sign(base[n])*Math.max(.1,Math.round(Math.abs(value[n])*10)/10)
            if(Math.abs(value[n])<.00001)value[n]=Math.sign(base[n])*.00001
        }
    }else{
        const denom=dir.rate-travel*dir.k
        if(denom<dir.rate*.03)return
        value[i]+=travel/denom
        if(snap)value[i]=Math.round(value[i]*10)/10
    }
    return value.map((n,j)=>j===i||i===3?+n.toFixed(5):n)
}
