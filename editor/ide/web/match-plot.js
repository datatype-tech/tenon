/** Map a dragged endpoint to local linear velocity, given a constant angular velocity. */
import {tr,el,span,clamp} from './core.js'
const aqua='#6ee7cb',peach='#ffae83',tau=Math.PI*2
function axis(turn,time){
    const w=turn*Math.PI/180,a=w*time
    return Math.abs(a)<1e-6?[time,time*a*.5]:[Math.sin(a)/w,(1-Math.cos(a))/w]
}
function predict({x,z,turn},t){
    const [a,b]=axis(turn,t)
    return [x*a+z*b,z*a-x*b,Math.sin(turn*t*Math.PI/180),Math.cos(turn*t*Math.PI/180)]
}
export function plot(v){
    const box=el('section','match-plot'),canvas=el('canvas')
    const cap=el('div','row match-caption'),scale=span('','mono muted')
    cap.append(span(tr('输入轨迹','Input trajectory'),'match-goal'),span(tr('选中轨迹','Matched trajectory'),'match-result'),el('i','fill'),scale)
    canvas.tabIndex=0
    canvas.title=tr('拖动终点调整移动方向和速度，方向键微调','Drag the endpoint to change direction and speed. Use the arrow keys to fine-tune.')
    canvas.setAttribute('aria-label',canvas.title)
    box.append(cap,canvas)
    const ctx=canvas.getContext('2d')
    let coords,drag
    function draw(){
        const w=canvas.clientWidth,h=canvas.clientHeight
        if(!v.data||!w||!h||!v.intent)return
        const dpi=Math.min(devicePixelRatio,2)
        canvas.width=Math.round(w*dpi);canvas.height=Math.round(h*dpi)
        ctx.scale(dpi,dpi)
        const goal=v.data.samples.map(t=>predict(v.intent,t))
        const choice=v.valid?v.pose?.trajectory||[]:[]
        const paths=[...goal,...choice]
        const extent=Math.max(1.05,...paths.map(([x,z])=>Math.hypot(x,z)))*1.24
        const [cx,cy,k]=coords=drag?.coords||[w/2,h/2,Math.min(w,h)/2/extent]
        const unit=Math.pow(2,Math.ceil(Math.log2(38/k)))
        scale.textContent=Number(unit.toPrecision(2))+tr(' m / 格',' m / cell')
        function line(x,y,x2,y2,colour,width=1){
            ctx.strokeStyle=colour;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.stroke()
        }
        const pitch=unit*k
        for(let x=cx%pitch;x<w;x+=pitch)line(x,0,x,h,'#ffffff10')
        for(let y=cy%pitch;y<h;y+=pitch)line(0,y,w,y,'#ffffff10')
        line(cx,0,cx,h,'#ffffff27');line(0,cy,w,cy,'#ffffff27')
        ctx.fillStyle='#9ca7b3'
        ctx.font='10px system-ui';ctx.fillText('+ Z',cx-26,14);ctx.fillText('+ X',w-25,cy-7)
        function path(points,ink,focus){
            let px=cx,py=cy
            for(const [x,z,s,c] of points){
                const nx=cx+k*x,ny=cy-k*z
                line(px,py,nx,ny,ink,focus?2:4)
                line(nx,ny,nx+11*s,ny-11*c,ink,1.7)
                ctx.strokeStyle=ink;ctx.lineWidth=focus?2:1.6;ctx.fillStyle=focus?ink:'#171d23'
                ctx.beginPath();ctx.arc(nx,ny,focus?2.8:7,0,tau);ctx.fill();ctx.stroke()
                px=nx;py=ny
            }
        }
        path(choice,peach,false)
        path(goal,aqua,true)
        ctx.fillStyle='#e7effb';ctx.beginPath()
        ctx.moveTo(cx,cy-7);ctx.lineTo(cx-5,cy+5);ctx.lineTo(cx+5,cy+5)
        ctx.closePath();ctx.fill()
    }
    const trim=x=>clamp(Math.round(x*100)/100,-1000,1000)
    function adjust(e){
        if(drag?.id!==e.pointerId)return
        const rect=canvas.getBoundingClientRect(),[cx,cy,k]=drag.coords
        const x=(e.clientX-rect.left-cx)/k,z=(cy-e.clientY+rect.top)/k
        const [a,b]=axis(v.intent.turn,v.data.samples.at(-1)),d=a*a+b*b
        if(d>1e-10)v.direct({x:trim((a*x-b*z)/d),z:trim((a*z+b*x)/d)},true)
    }
    canvas.onpointerdown=e=>{
        if(e.button!==0||!coords||drag)return
        canvas.setPointerCapture(e.pointerId)
        drag={id:e.pointerId,coords}
        adjust(e)
    }
    canvas.onpointermove=adjust
    canvas.onlostpointercapture=e=>{
        if(e.pointerId!==drag?.id)return
        drag=null
        v.direct({})
    }
    canvas.onkeydown=e=>{
        const key={ArrowUp:[0,1],ArrowDown:[0,-1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key]
        if(!key)return
        e.preventDefault();e.stopPropagation()
        v.direct({x:trim(v.intent.x+key[0]*.1),z:trim(v.intent.z+key[1]*.1)})
    }
    const observer=new ResizeObserver(draw)
    observer.observe(canvas)
    return {box,draw,close:()=>observer.disconnect()}
}
