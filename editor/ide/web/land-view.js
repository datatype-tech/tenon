import {tr,el,span,fail} from './core.js'
import {raster,index,height} from './land-grid.js'
import {scatter} from './land-scatter.js'
import {camera,center} from './land-space.js'
import {renderer} from './land-render.js'
import {overlay} from './land-overlay.js'
import {controls} from './land-input.js'

/** Coalesce multiple pointer moves into one geometry upload per browser frame.
 * A hover only invalidates the separate annotation canvas.
 */
export function viewport(v,host,stat){
    const engine=renderer(host,()=>schedule())
    const canvas=el('canvas','land-input')
    canvas.tabIndex=0
    canvas.setAttribute('aria-label',tr('地形视口','Terrain viewport'))
    const ctx=canvas.getContext('2d')
    const badge=el('div','land-badge row')
    const mode=span(''),scale=span('')
    badge.append(mode,scale)
    const probe=span('','land-probe')
    host.append(canvas,badge,probe)
    let frame=0,dirty=true,changed=true,closed=false
    const resize=new ResizeObserver(()=>schedule())
    resize.observe(host)
    function refresh(){
        const data=v.preview??v.data
        const g=v.gridData=raster(data,v.pending??v.raw)
        v.plots=scatter(data,g)
        v.totals=data.scatter.map(()=>0)
        for(const p of v.plots)v.totals[p.layer]++
        const count=data.scatter.reduce((sum,s)=>sum+s.count,0)
        if(v.camera.focus===undefined)v.camera.focus=center(g)
        stat.textContent=g.cells+tr('² 网格 · ','² grid · ')+g.span+' m · '+v.plots.length+' / '+count+tr(' 实例',' instances')
        if(count!==v.plots.length)stat.title=tr('受到坡度、高度、密度、间距和尝试次数限制','Capped by slope, height, density, spacing and placement attempts')
        else stat.removeAttribute('title')
        scale.textContent=g.low.toFixed(2)+' – '+g.high.toFixed(2)+' m'
        dirty=false
    }
    function draw(){
        frame=0
        if(closed||!v.current()||!v.data||host.clientWidth<1||host.clientHeight<1)return
        const ratio=Math.min(2,window.devicePixelRatio||1),w=host.clientWidth,h=host.clientHeight
        const width=Math.round(w*ratio),heightPx=Math.round(h*ratio)
        if(canvas.width!==width)canvas.width=width
        if(canvas.height!==heightPx)canvas.height=heightPx
        if(dirty)refresh()
        const g=v.gridData
        if(!engine.ready())v.camera.plan=true
        mode.textContent=!engine.ready()?tr('二维模式','2D mode'):v.camera.plan?tr('俯视','Top'):tr('正交','Ortho')
        if(changed){
            v.view=camera(g,v.camera,w,h)
            engine.draw(v,v.view,width,heightPx)
            changed=false
        }
        overlay(ctx,v,ratio,!engine.ready())
        if(v.pointer){
            const [x,,z]=v.pointer
            const y=height(g,x,z),mask=g.density[index(g,x,z)]/255
            probe.textContent='X '+x.toFixed(2)+'   Y '+y.toFixed(2)+'   Z '+z.toFixed(2)+tr('   密度 ','   Density ')+Math.round(mask*100)+'%'
        }
        probe.hidden=!v.pointer
    }
    function schedule(rebuild=false,hover=false){
        if(closed)return
        dirty=dirty||rebuild
        changed=changed||!hover||dirty
        frame||=requestAnimationFrame(()=>{try{draw()}catch(error){fail(error)}})
    }
    v.draw=schedule
    v.overlay=()=>schedule(false,true)
    const input=controls(v,canvas)
    v.cancel=input.cancel
    return {
        /** Keep picking available between a document edit and the next GPU upload. */
        reset(){
            v.cancel()
            refresh()
            const w=host.clientWidth,h=host.clientHeight
            v.view=w&&h?camera(v.gridData,v.camera,w,h):null
            schedule()
        },
        close(){
            closed=true
            input.close()
            resize.disconnect()
            cancelAnimationFrame(frame)
            engine.close()
        }
    }
}
