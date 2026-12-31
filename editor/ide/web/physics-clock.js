import {tr,btn,el,span,icon,input,clamp} from './core.js'
import {options} from './rig-input.js'
import {angular,current,kinds} from './physics-data.js'
import {interpolate} from './physics-samples.js'

const degrees=x=>(x*180/Math.PI).toFixed(1)+'°'
const metres=x=>x.toFixed(3)+' m'

function readout(v){
    const r=current(v)
    if(!r)return v.data.bodies.length+tr(' 个刚体  ·  ',' bodies  ·  ')+v.data.joints.length+tr(' 个关节',' joints')
    if(!v.frame)return r.id
    if(v.group==='bodies'){
        const p=v.frame.bodies.slice(v.index*7,v.index*7+3)
        return r.id+'   '+Array.from(p,n=>n.toFixed(2)).join('  ')+' m'
    }
    const [x,twist,force,broken]=v.frame.joints.slice(v.index*4,v.index*4+4)
    const cols=[r.id,kinds[r.type??'ball']]
    if(broken>=0)cols.push(tr('断开 ','Broken ')+(broken/120).toFixed(3)+' s')
    else if(angular(r.type))cols.push(degrees(x)+(r.type==='swing'?' / '+degrees(twist):''))
    else if(r.type==='slider'||r.type==='distance')cols.push(metres(x))
    cols.push(force.toFixed(1)+' N')
    return cols.join('  ·  ')
}

/** Transport and force trace share the engine's 120 Hz clock. */
export function clock(v,stage){
    const box=el('div','ph-clock')
    const line=el('div','row ph-ruler')
    const meter=el('div','ph-meter')
    const trace=el('canvas')
    const stats=span('','floating ph-info mono')
    const badge=btn('X',tr('清除冲量','Clear impulse'),()=>v.preview(),'','floating ph-push')
    stage.append(stats,badge)
    let id=0,prev=0,playing=false
    const start=btn('RotateCcw',tr('回到模拟起点','Rewind simulation'),()=>v.push?v.preview():seek(0))
    const play=btn('Play',tr('播放模拟','Play simulation'),()=>playing?pause():run())
    const step=btn('StepForward',tr('下一采样帧','Next sample'),()=>{
        const frame=v.samples.frames.find(f=>f.tick>v.time*120+1e-6)
        seek(frame?frame.tick/120:0)
    })
    const speed=options([.1,.25,.5,1,2].map(x=>[x,x+'×']),1)
    speed.className=''
    speed.setAttribute('aria-label',tr('播放速度','Playback speed'))
    const pos=input(tr('模拟时间（秒）','Simulation time (s)'),'','number')
    pos.step='any';pos.min=0;pos.className='mono'
    const rail=input(tr('物理时间线','Physics timeline'),'','range')
    rail.min=0;rail.step='any';rail.className='fill'
    const length=span('','muted mono small')
    line.append(start,play,step,speed,pos,rail,length)
    const peak=span('','mono small')
    meter.append(peak,trace);box.append(meter,line)
    pos.onchange=()=>seek(Number.isFinite(pos.valueAsNumber)?pos.valueAsNumber:v.time)
    rail.oninput=()=>seek(+rail.value)
    const end=()=>Math.round((v.data.duration??4)*120)/120
    trace.onclick=e=>seek(e.offsetX/trace.clientWidth*end())
    function chart(){
        meter.hidden=!v.data||v.group!=='joints'||!v.samples
        if(meter.hidden)return
        const frames=v.samples.frames
        const loads=frames.map(f=>f.joints[4*v.index+2])
        const max=Math.max(...loads)
        const limit=current(v).breakForce??0
        const range=Math.max(1,max,limit)
        const tick=frames.at(-1).joints[4*v.index+3]
        peak.textContent=tr('峰值 ','Peak ')+max.toFixed(1)+' N'
        const w=trace.width=Math.max(1,Math.round(trace.clientWidth*devicePixelRatio))
        const h=trace.height=64
        const ctx=trace.getContext('2d')
        const x=t=>t/(end()*120)*w,y=f=>h-3-(h-6)*f/range
        ctx.beginPath()
        frames.forEach((f,i)=>ctx.lineTo(x(f.tick),y(loads[i])))
        ctx.strokeStyle='#7fded5';ctx.lineWidth=2.6;ctx.stroke()
        ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.fillStyle='#76e0d226';ctx.fill()
        ctx.fillStyle='#ff9872'
        if(limit)ctx.fillRect(0,y(limit)-1,w,2)
        if(tick>=0)ctx.fillRect(x(tick)-1,0,3,h)
        trace.title=tr('点击定位','Click to locate')+(limit?tr(' · 断裂力 ',' · Break force ')+limit+' N':'')+(tick>=0?tr(' · 断开于 ',' · Broken at ')+(tick/120).toFixed(3)+' s':'')
    }
    const resize=new ResizeObserver(chart)
    resize.observe(trace)
    function display(){
        if(!v.data)return
        v.frame=v.samples?interpolate(v.samples.frames,v.time*120):null
        pos.value=+v.time.toFixed(5);rail.value=v.time
        stats.textContent=readout(v)
        stage.dataset.tick=v.frame?.tick??''
        meter.style.setProperty('--at',v.time/end()*100+'%')
        v.draw()
    }
    function updatePlay(){
        play.replaceChildren(icon(playing?'Pause':'Play',15))
        play.setAttribute('aria-pressed',playing)
        play.title=playing?tr('暂停模拟','Pause simulation'):tr('播放模拟','Play simulation')
        play.setAttribute('aria-label',play.title)
    }
    function refresh(){
        for(const node of [play,pos,rail,step])node.disabled=!v.samples
        rail.max=pos.max=end()
        length.textContent=+end().toFixed(3)+' s'
        badge.hidden=!v.push
        if(v.push)badge.replaceChildren(icon('X',13),span(v.push.body+tr(' · 冲量 ',' · Impulse ')+v.push.impulse.join('  ')+' N·s'))
        display()
        chart()
    }
    function frame(now){
        if(!v.current()||!playing)return
        if(document.hidden)prev=0
        else{
            const dt=prev?Math.min(.15,(now-prev)*.001):0
            prev=now
            v.time=Math.min(end(),v.time+dt*Number(speed.value))
            display()
            if(v.time>=end())pause()
        }
        if(playing)id=requestAnimationFrame(frame)
    }
    function run(){
        if(!v.samples||playing)return
        if(v.time>=end())v.time=0
        prev=0;playing=true
        updatePlay()
        id=requestAnimationFrame(frame)
    }
    function pause(){
        if(!playing)return
        cancelAnimationFrame(id)
        playing=false
        updatePlay()
    }
    function seek(t){
        pause()
        v.time=clamp(t,0,end())
        display()
    }
    return {box,refresh,play:run,seek,pause,close(){pause();resize.disconnect()}}
}
