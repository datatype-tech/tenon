import {tr,el} from './core.js'
import {hz,clamp,gain,fade,envelope} from './audio-data.js'

export function waveform(channels,cut,select,seek){
    const total=channels[0].length
    const stereo=channels.map(channel=>envelope(channel))
    let mono
    const box=el('div','a-roll'),canvas=el('canvas'),needle=el('i','a-cursor')
    box.append(canvas,needle)
    canvas.tabIndex=0
    canvas.setAttribute('aria-label',tr('波形。拖动选段或边缘，单击定位，滚轮缩放，方向键精调。','Waveform. Drag a range or edge, click to seek, scroll to zoom and use arrow keys to fine-tune.'))
    const g=canvas.getContext('2d')
    let l=0,r=total,width=1,height=1,time=0,handle=null,task
    const pos=i=>(i-l)/(r-l)*width
    const at=x=>Math.round(l+(r-l)*x/width)
    function cursor(i){
        time=i
        needle.hidden=i<l||i>r
        needle.style.left=clamp(pos(i),0,width-1)+'px'
    }
    function render(){
        cancelAnimationFrame(task)
        task=requestAnimationFrame(draw)
    }
    function draw(){
        width=box.clientWidth;height=box.clientHeight
        if(!width||!height)return
        const scale=Math.min(3,devicePixelRatio)
        canvas.width=width*scale;canvas.height=height*scale;g.scale(scale,scale)
        if(cut.mono&&stereo.length===2&&!mono)mono=[envelope(...channels)]
        const lines=cut.mono&&mono?mono:stereo
        const top=29,bottom=16,h=(height-top-bottom)/lines.length
        const x1=pos(cut.start),x2=pos(cut.end)
        const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)}
        rect(0,top,width,height-top,'#17191e')
        rect(x1,top,x2-x1,height-top,'#20302d')
        g.font='11px ui-monospace, monospace'
        const step=72*(r-l)/width/hz
        const unit=10**Math.floor(Math.log10(step))
        const spacing=[1,2,5,10].find(x=>x*unit>=step)*unit
        for(let s=Math.ceil(l/(hz*spacing))*spacing;s<r/hz;s+=spacing){
            const x=pos(hz*s)
            rect(x,top-5,1,height,'#ffffff14')
            g.fillStyle='#a4aab5'
            g.fillText(s.toFixed(Math.max(1,-Math.floor(Math.log10(unit))))+' s',x+4,17)
        }
        const factor=gain(cut.db)
        lines.forEach((range,j)=>{
            const mid=top+h*(j+.5),radius=h*.415
            rect(0,mid,width,1,'#ffffff2a')
            for(const offset of [-.5,.5])rect(0,mid+radius*offset,width,1,'#ffffff0b')
            if(j)rect(0,top+h*j,width,1,'#ffffff16')
            for(let x=0;x<width;x++){
                const a=Math.min(at(x),r-1),b=Math.min(r,Math.max(a+1,at(x+1)))
                const [min,max]=range(a,b)
                const inside=x>=x1&&x<x2
                const w=inside?factor*fade(cut,clamp(a,cut.start,cut.end-1)):1
                const y=mid-clamp(max*w,-1,1)*radius
                const z=mid-clamp(min*w,-1,1)*radius
                const over=max*w>1||min*w< -1
                rect(x,y,1,Math.max(1,z-y),!inside?'#555d69':over?'#ff866a':j?'#99beff':'#76dfba')
            }
            g.fillStyle='#b9bec9'
            g.fillText(lines.length===1?'M':j?'R':'L',8,mid-radius+8)
        })
        if(cut.rise||cut.fall){
            g.beginPath()
            for(let x=Math.max(0,x1);x<=Math.min(x2,width);x++){
                g.lineTo(x,top+5+(1-fade(cut,clamp(at(x),cut.start,cut.end-1)))*(height-top-bottom-10))
            }
            g.strokeStyle='#f5bb77';g.stroke()
        }
        for(const [x,w] of [[x1,1],[x2-2,-1]]){
            rect(x,top,2,height,'#ff9178')
            rect(x,top,8*w,12,'#ff9178')
        }
        cursor(time)
    }
    function zoom(factor,center=clamp((cut.start+cut.end)/2,l,r)){
        const span=clamp(Math.round((r-l)*factor),Math.min(total,48),total)
        l=clamp(Math.round(center-(center-l)*span/(r-l)),0,total-span)
        r=l+span;render()
    }
    const x=e=>clamp(e.clientX-canvas.getBoundingClientRect().left,0,width)
    canvas.addEventListener('wheel',e=>{
        if(!e.deltaY)return
        e.preventDefault()
        if(e.shiftKey){
            const offset=clamp(Math.round(Math.sign(e.deltaY)*(r-l)*.15),-l,total-r)
            l+=offset;r+=offset;render()
        }else zoom(e.deltaY<0?.75:4/3,at(x(e)))
    },{passive:false})
    canvas.onpointerdown=e=>{
        if(handle||e.button)return
        canvas.setPointerCapture(e.pointerId)
        const a=x(e),p=Math.abs(a-pos(cut.start)),q=Math.abs(a-pos(cut.end))
        const fixed=Math.min(p,q)<14?(p<=q?cut.end:cut.start):at(a)
        handle={id:e.pointerId,fixed,a}
    }
    canvas.onpointermove=e=>{
        if(!handle||handle.id!==e.pointerId)return
        const {fixed,a}=handle
        if(!handle.drag&&Math.abs(x(e)-a)<3)return
        handle.drag=true
        const end=at(x(e))
        if(fixed!==end)select(Math.min(fixed,end),Math.max(fixed,end),handle)
    }
    canvas.onpointerup=e=>{
        if(e.pointerId!==handle?.id)return
        if(!handle.drag)seek(at(x(e)))
        handle=null
    }
    canvas.onlostpointercapture=e=>{if(e.pointerId===handle?.id)handle=null}
    const observer=new ResizeObserver(render)
    observer.observe(box)
    return {box,canvas,render,cursor,zoom,fit:()=>zoom(total),
        focus:()=>{l=cut.start;r=cut.end;render()},
        destroy(){observer.disconnect();cancelAnimationFrame(task)}}
}
