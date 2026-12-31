import {tr,el,guard,clamp,debounce} from './core.js'
import {move} from './camera.js'
import {pointKind,reach} from './rig-data.js'
import {projector,chain} from './rig-geometry.js'
import {overlay,labels} from './rig-guides.js'
import {ghost} from './rig-key.js'

const point=e=>[e.clientX,e.clientY]
const colour='#ff9573',cyan='#72e9e0'
export function layer(v,stage){
    const canvas=el('canvas','rig-overlay')
    const ctx=canvas.getContext('2d')
    stage.append(canvas)
    let projection,picks=[],g
    const refresh=debounce(()=>v.preview.render(),135)
    function line(a,b,ink,size=1.5){
        if(!a||!b)return
        ctx.strokeStyle=ink;ctx.lineWidth=size
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke()
    }
    function dot(p,ink,size){
        ctx.fillStyle=ink;ctx.strokeStyle='#10151aca';ctx.lineWidth=1.2
        ctx.beginPath();ctx.arc(p.x,p.y,size,0,2*Math.PI);ctx.fill();ctx.stroke()
    }
    function target(input,anchor,pole){
        const world=g?.start&&g.pole===pole?g.point:input
        const p=projection.screen(world)
        if(!p)return
        const ink=pole?'#f7cd75':colour
        ctx.setLineDash([5,4]);line(p,anchor,ink);ctx.setLineDash([])
        ctx.save()
        ctx.translate(p.x,p.y)
        if(pole)ctx.rotate(Math.PI/4)
        ctx.fillStyle='#191d24a1';ctx.strokeStyle=ink;ctx.lineWidth=2
        ctx.beginPath()
        if(pole)ctx.rect(-6,-6,12,12)
        else ctx.arc(0,0,10,0,Math.PI*2)
        ctx.fill();ctx.stroke()
        ctx.restore()
        dot(p,ink,3)
        picks.unshift({...p,world,pole})
    }
    function draw(){
        picks=[]
        const w=canvas.clientWidth,h=canvas.clientHeight
        const ratio=Math.min(devicePixelRatio,2)
        canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)
        if(!v.lens||!v.pose||!w||!h||!v.overlay)return
        ctx.scale(ratio,ratio)
        projection=projector(g?.camera||v.lens,w,h)
        const {nodes,hints}=v.pose
        const screen=p=>projection.screen(p)
        const pos=nodes.map(n=>screen(n.position))
        const c=v.data?.controls?.[v.selected]
        const hint=c&&hints[v.selected]
        const end=hint?.tip>=0?hint.tip:hint?.bone
        const group=overlay(v)
        const head=c?.type==='pin'?group.head:hint?.bone
        const ids=hint&&c.type!=='shape'?chain(nodes,head,end):[]
        for(let i=0;i<pos.length;i++){
            const parent=nodes[i].parent
            if(parent<0||!pos[i]||!pos[parent])continue
            const hot=ids.includes(i)&&ids.includes(parent)
            line(pos[parent],pos[i],'#0b131ad6',hot?5:3)
            const shared=group.ids.has(i)&&group.ids.has(parent)
            line(pos[parent],pos[i],hot?colour:shared?'#85f4d7':'#93e9e4b0',hot?2.7:shared?2.1:1.4)
        }
        /** Draw the solved foot, including reach limits and partial contact blend. */
        for(const {probes} of v.pose.plant?.feet??[])if(probes){
            const points=probes.map(([x,y,z])=>screen([x,y,z]))
            const links=v.data?.plant?.sole?.points?points.map((_,i)=>[i,(i+1)%points.length]):[[1,2],[2,4],[4,3],[3,1]]
            for(const [a,b] of links)line(points[a],points[b],'#d6f5ffb0',1.2)
            for(const [i,[x,y,z,h]] of probes.entries()){
                const p=points[i]
                if(!p)continue
                const ink=h===-2?'#737d89':y<h-.00001?'#ff634c':y>h+.00001?'#ffd07a':'#a5ffd5'
                if(h!==-2)line(p,screen([x,h,z]),ink,2.5)
                dot(p,ink,i?3.4:2.6)
            }
        }
        for(const [i,p] of pos.entries())if(p){
            const active=i===v.bone
            const channel=v.data?.bones?.includes(nodes[i].name)
            dot(p,active?'#fff':channel||ids.includes(i)?colour:cyan,active?5:channel?4.2:2.65)
            const foot=v.pose.plant?.feet.find(f=>f.node===i)
            if(foot?.weight>0){
                ctx.strokeStyle=foot.locked?'#a5ffd5':colour
                ctx.lineWidth=2
                ctx.beginPath()
                ctx.arc(p.x,p.y,8,-Math.PI/2,(2*foot.weight-.5)*Math.PI)
                ctx.stroke()
            }
            if(nodes[i].name)picks.push({...p,index:i})
        }
        labels(ctx,group,screen,pos,line,picks,w,h)
        if(hint&&pointKind(c.type)){
            if((reach(c.type)||c.type==='pin')&&c.pole)target(c.pole,pos[nodes[end]?.parent],true)
            target(hint.target,pos[end],false)
        }
    }
    function hit(e){
        const r=canvas.getBoundingClientRect()
        const distance=p=>Math.hypot(p.x-e.clientX+r.left,p.y-e.clientY+r.top)
        const options=picks.filter(p=>distance(p)<(p.world?15:e.pointerType==='touch'?14:7))
        return options.find(p=>p.world)||options.sort((a,b)=>distance(a)-distance(b)||a.z-b.z)[0]
    }
    canvas.onpointerdown=e=>{
        if(!v.lens||g||e.button>1)return
        const item=hit(e)
        v.pause()
        if(item?.control!==undefined)v.select(item.control)
        canvas.setPointerCapture(e.pointerId)
        g={id:e.pointerId,source:v.source,selected:v.selected,from:point(e),item,projection,lens:v.lens,pan:e.button===1||e.altKey}
        if(item?.world&&v.tab.editable)Object.assign(g,{start:item.world,point:item.world,pole:item.pole})
    }
    canvas.onpointermove=e=>{
        if(!g){
            const p=hit(e)
            canvas.style.cursor=p?.world?'move':p?'pointer':'grab'
            canvas.title=p?.world?(p.pole?tr('弯曲参考点','Pole target'):tr('目标点','Target'))+tr(' · Shift 调整深度 · Ctrl 吸附',' · Shift for depth · Ctrl to snap'):
                p?v.pose.nodes[p.index].name:tr('拖动环绕 · Alt 平移 · 滚轮缩放','Drag to orbit · Alt to pan · Scroll to zoom')
            return
        }
        if(g.id!==e.pointerId)return
        if(g.source!==v.source||g.selected!==v.selected)return finish(e,false)
        const dx=e.clientX-g.from[0],dy=e.clientY-g.from[1]
        if(!g.moved&&Math.hypot(dx,dy)<3)return
        g.moved=true
        if(g.start){
            v.previewing=true
            g.point=g.projection.drag(g.start,dx,dy,e.shiftKey,e.ctrlKey||e.metaKey)
            if(!v.preview.busy)v.preview.render(true,false,ghost(v,g))
        }else{
            const {pos,target}=move(g.lens,dx,dy,1,g.pan,.001)
            g.camera={pos,target,fov:g.lens.fov}
        }
        draw()
    }
    function finish(e,save){
        if(g?.id!==e.pointerId)return
        const drag=g
        g=null
        v.previewing=false
        if(drag.source!==v.source||drag.selected!==v.selected)save=false
        if(!save||!drag.moved){
            if(!drag.moved&&save&&drag.item?.index!==undefined)v.pick(drag.item.index)
            if(drag.start&&drag.moved&&v.data)v.preview.render()
        }else if(drag.start)v.update(ghost(v,drag))
        else{v.camera=drag.camera;v.preview.render()}
        draw()
    }
    canvas.onpointerup=guard(e=>finish(e,true))
    canvas.onlostpointercapture=e=>finish(e,false)
    canvas.onwheel=e=>{
        if(g||!v.lens)return
        e.preventDefault();v.pause()
        const {pos,target}=move(v.camera||v.lens,0,0,Math.exp(clamp(e.deltaY*.001,-.7,.7)),false,.001)
        v.camera={pos,target,fov:v.lens.fov}
        refresh()
    }
    const ro=new ResizeObserver(draw)
    ro.observe(canvas)
    return {draw,close(){ro.disconnect();refresh.cancel()}}
}
