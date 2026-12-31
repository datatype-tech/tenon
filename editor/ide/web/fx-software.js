import {projector} from './rig-geometry.js'

/** A projected preview for browsers without floating point framebuffer support. */
export function software(canvas){
    const ctx=canvas.getContext('2d')
    function grid(p,y){
        ctx.lineWidth=1
        ctx.strokeStyle='#6c84aa32'
        for(let i=-16;i<=16;i++){
            for(const z of [true,false]){
                let pen=false
                ctx.beginPath()
                for(let j=-16;j<=16;j++){
                    const q=p.screen(z?[i/4,y,j/4]:[j/4,y,i/4])
                    if(!q)continue
                    if(!pen)ctx.moveTo(q.x,q.y)
                    else ctx.lineTo(q.x,q.y)
                    pen=true
                }
                ctx.stroke()
            }
        }
    }
    function draw(v,data){
        const {width:w,height:h}=canvas
        const p=projector(v.camera,w,h)
        ctx.fillStyle='#141b27'
        ctx.fillRect(0,0,w,h)
        if(v.grid)grid(p,v.data?.floor>-10000?v.data.floor:0)
        const scale=Math.min(w,h)*1.63543
        const rows=[]
        for(let i=0;i<data.length;i+=14){
            const pos=data.subarray(i+2,i+5),c=p.screen(pos)
            if(!c)continue
            rows.push({pos,c,i})
        }
        for(const {pos,c,i} of rows.sort((a,b)=>b.c.z-a.c.z)){
            const r=data[i+5]
            const axis=p.screen(pos.map((x,q)=>x+data[i+6+q]*r/data[i+9]))
            const dx=axis?axis.x-c.x:0,dy=axis?axis.y-c.y:0
            const size=Math.max(.5,scale*r/c.z)
            const color=Array.from(data.subarray(i+10,i+13),n=>Math.round(255*Math.sqrt(n/(1+n))))
            const density=data[i+13]
            ctx.save()
            ctx.translate(c.x,c.y)
            ctx.rotate(Math.atan2(dy,dx))
            ctx.scale(Math.max(size,Math.hypot(dx,dy)),size)
            const glow=ctx.createRadialGradient(0,0,0,0,0,1)
            const alpha=1-Math.exp(-Math.abs(density))
            glow.addColorStop(0,'rgba('+color+','+alpha+')')
            glow.addColorStop(.55,'rgba('+color+','+alpha*.43+')')
            glow.addColorStop(1,'rgba('+color+',0)')
            ctx.globalCompositeOperation=density<0?'lighter':'source-over'
            ctx.fillStyle=glow
            ctx.fillRect(-1,-1,2,2)
            ctx.restore()
        }
    }
    return {draw,close(){}}
}
