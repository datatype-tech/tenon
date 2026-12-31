import {coord,ground,height} from './land-grid.js'

/** One texel per cell. Keep the normal and shadow maps on their original units. */
export function walkTexture(gl){
    const texture=gl.createTexture(),target=gl.TEXTURE_2D
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(target,texture)
    for(const mode of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(target,mode,gl.NEAREST)
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(target,axis,gl.CLAMP_TO_EDGE)
    gl.texImage2D(target,0,gl.R8,1,1,0,gl.RED,gl.UNSIGNED_BYTE,null)
    gl.activeTexture(gl.TEXTURE0)
    let last
    return {
        bind(u,data){
            gl.uniform1i(u('traversable'),1)
            gl.uniform1i(u('showWalk'),!!data)
            if(!data||data===last)return
            last=data
            const bytes=Uint8Array.from(data.walkable,ch=>ch==='1'?255:0)
            gl.activeTexture(gl.TEXTURE1)
            gl.bindTexture(target,texture)
            gl.texImage2D(target,0,gl.R8,data.cells,data.cells,0,gl.RED,gl.UNSIGNED_BYTE,bytes)
            gl.activeTexture(gl.TEXTURE0)
        },
        close(){gl.deleteTexture(texture)}
    }
}

const cache=new WeakMap()
function fallback(ctx,v,g,data){
    let image=cache.get(data)
    if(!image){
        image=document.createElement('canvas')
        const n=data.cells
        image.width=image.height=n
        const dst=image.getContext('2d'),pixels=dst.createImageData(n,n)
        for(let i=0;i<n*n;i++)if(data.walkable[i]==='1')pixels.data.set([31,236,184,150],4*i)
        dst.putImageData(pixels,0,0)
        cache.set(data,image)
    }
    const p=ground(g,0),[x,y]=v.view.project([p,0,p]),size=g.span*v.view.pixels
    ctx.imageSmoothingEnabled=false
    ctx.drawImage(image,x,y,size,size)
}

/** Draw a segment to each shared edge. Do not cut through crests between cell centres. */
export function walkOverlay(ctx,v,software){
    const data=v.walk.data
    if(!data)return
    const {project}=v.view,g=v.gridData,n=g.cells
    ctx.save()
    if(software)fallback(ctx,v,g,data)
    const center=id=>[ground(g,id%n+.5),ground(g,Math.floor(id/n)+.5)]
    const point=([x,z])=>project([x,height(g,x,z),z])
    const path=new Path2D()
    let last
    for(const id of data.route){
        const p=center(id)
        if(last){
            const mid=point([(p[0]+last[0])*.5,(p[1]+last[1])*.5])
            path.lineTo(mid[0],mid[1])
            const [x,y]=point(p)
            path.lineTo(x,y)
        }else{
            const [x,y]=point(p)
            path.moveTo(x,y)
        }
        last=p
    }
    ctx.lineJoin=ctx.lineCap='round'
    for(const [color,width] of [['#092433de',6],['#fff6c9',3]]){
        ctx.lineWidth=width
        ctx.strokeStyle=color
        ctx.stroke(path)
    }
    ctx.font='bold 12px system-ui,sans-serif'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    for(const [i,[u,w]] of v.walkOptions.points.entries()){
        const cell=a=>Math.min(n-1,Math.floor(coord(g,a)))
        const id=cell(w)*n+cell(u)
        const [x,y]=point(center(id))
        ctx.beginPath()
        ctx.arc(x,y,10,0,2*Math.PI)
        ctx.lineWidth=2
        ctx.strokeStyle='#fff'
        ctx.fillStyle=data.walkable[id]==='1'?(i?'#cb5a1c':'#09596c'):'#a13246'
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle='#fff'
        ctx.fillText(i?'B':'A',x,y)
    }
    ctx.restore()
}
