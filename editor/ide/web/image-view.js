import {tr,el,span,btn,icon,clamp,download,blob,base,stem,guard} from './core.js'
import {panel} from './dialogs.js'

const W=image=>image.naturalWidth||image.width
const H=image=>image.naturalHeight||image.height
const dist=([a,b])=>Math.hypot(a.x-b.x,a.y-b.y)
const mid=([a,b])=>b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2}:a

function probe(){
    const pixel=el('canvas')
    pixel.width=pixel.height=1
    const ctx=pixel.getContext('2d',{willReadFrequently:true})
    return (source,x,y)=>{
        ctx.clearRect(0,0,1,1)
        ctx.drawImage(source,x,y,1,1,0,0,1,1)
        const bytes=ctx.getImageData(0,0,1,1).data
        return '#'+[...bytes].slice(0,bytes[3]===255?3:4).map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase()
    }
}

/** Offsets, pan distance and pixels per sample all use physical display pixels.
 * The viewport is the only allocation here, including when looking at 4K files. */
export async function inspectImage(image,title,original=null){
    if(image.decode)await image.decode()
    if(!W(image)||!H(image))throw Error(tr('图像还未就绪','Image not ready'))
    const w=W(image),h=H(image),body=el('div','pixel-view stack fill'),area=el('div','pixel-area fill')
    const canvas=el('canvas'),ctx=canvas.getContext('2d'),sample=probe()
    const divider=el('button','pixel-divider'),handle=el('span','row')
    handle.append(icon('ChevronLeft',13),icon('ChevronRight',13))
    divider.type='button';divider.append(handle);divider.hidden=!original
    divider.setAttribute('role','slider');divider.setAttribute('aria-label',tr('原图分界','Original divider'))
    divider.setAttribute('aria-valuemin',0);divider.setAttribute('aria-valuemax',100)
    divider.title=tr('左右拖动对比原图','Drag to compare')
    const mode=el('div','pixel-stats row'),size=span(w+' × '+h,'mono'),xy=span('','mono')
    const rgba=el('span','pixel-rgba row'),status=span('','mono')
    const zoom=el('div','pixel-tools row')
    area.append(canvas,divider)
    if(original)area.append(span(tr('原图','Original'),'pixel-left'),span(tr('处理后','Processed'),'pixel-right'))
    const save=async()=>{
        if(image.src)return download(image.src,base(title))
        const file=await new Promise(resolve=>image.toBlob(resolve,'image/png'))
        if(!file)throw Error(tr('无法生成 PNG','Cannot create PNG'))
        blob(file,stem(title)+'.png','image/png')
    }
    mode.append(icon('Image',14),size,el('i','sep'),xy,el('i','fill'),rgba)
    body.append(area,mode,zoom)
    let z=1,x=0,y=0,ratio=.5,fit=true,limit=1,request,point
    const pointers=new Map()
    const fitButton=btn('Scan',tr('适应窗口','Fit window'),()=>layout(true),tr('适应','Fit'),'pixel-fit',15)
    const native=btn(null,tr('一个源像素对应一个屏幕像素','One source pixel per screen pixel'),()=>scale(1),'1∶1','pixel-native')
    zoom.append(fitButton,native,el('i','sep'),btn('Minus',tr('缩小','Zoom out'),()=>scale(z/1.5)),status,
        btn('Plus',tr('放大','Zoom in'),()=>scale(z*1.5)),el('i','fill'),span(tr('拖动平移 · 滚轮或双指缩放','Drag to pan · Scroll or pinch to zoom'),'small muted'),
        btn('Download',tr('下载原始尺寸','Download full size'),save,'','square',16))
    function render(){
        request=0
        const width=canvas.width,height=canvas.height
        ctx.clearRect(0,0,width,height)
        const sw=Math.round(w*z),sh=Math.round(h*z)
        const left=Math.round(x),top=Math.round(y)
        ctx.imageSmoothingEnabled=z<1
        ctx.imageSmoothingQuality='high'
        function draw(source){ctx.drawImage(source,left,top,sw,sh)}
        draw(image)
        if(original){
            ctx.save();ctx.beginPath();ctx.rect(0,0,Math.round(width*ratio),height);ctx.clip()
            ctx.clearRect(0,0,width,height);draw(original);ctx.restore()
            divider.style.left=ratio*100+'%'
            divider.setAttribute('aria-valuenow',Math.round(ratio*100))
        }
        fitButton.setAttribute('aria-pressed',fit)
        native.setAttribute('aria-pressed',!fit&&z===1)
        status.textContent=+(z*100).toFixed(1)+'%'
        const i=Math.floor(((point?.x??width/2)-left)*w/sw)
        const j=Math.floor(((point?.y??height/2)-top)*h/sh)
        rgba.replaceChildren();xy.textContent=''
        if(i<0||j<0||i>=w||j>=h)return
        xy.textContent=i+', '+j
        for(const source of original?[original,image]:[image]){
            const hex=sample(source,i,j)
            const chip=el('i')
            chip.style.backgroundColor=hex
            rgba.append(chip,span(hex,'mono'))
        }
    }
    function refresh(){
        function bound(value,length,total){
            return total<=length?(length-total)/2:clamp(value,length-total,0)
        }
        x=bound(x,canvas.width,w*z);y=bound(y,canvas.height,h*z)
        request||=requestAnimationFrame(render)
    }
    function scale(next,anchor,move=anchor){
        const at=anchor||{x:canvas.width/2,y:canvas.height/2}
        const level=clamp(next,Math.min(limit,1),Math.max(24,limit))
        x=(move||at).x-(at.x-x)*level/z;y=(move||at).y-(at.y-y)*level/z
        z=level;fit=false;refresh()
    }
    function layout(reset=fit){
        const width=area.clientWidth,height=area.clientHeight
        if(!width||!height)return
        const dpr=Math.min(devicePixelRatio||1,8192/Math.max(width,height),Math.sqrt(16777216/(width*height)))
        const old={x:canvas.width/2,y:canvas.height/2}
        canvas.width=Math.max(1,Math.round(width*dpr));canvas.height=Math.max(1,Math.round(height*dpr))
        limit=Math.min(canvas.width/w,canvas.height/h)
        pointers.clear();point=null
        const center={x:canvas.width/2,y:canvas.height/2}
        scale(reset?limit:z,old,center);fit=reset
    }
    const coords=e=>{
        const box=canvas.getBoundingClientRect()
        return {x:(e.clientX-box.x)*canvas.width/box.width,y:(e.clientY-box.y)*canvas.height/box.height}
    }
    let dragging=null
    area.onpointerdown=e=>{
        if(e.button!==0||pointers.size>=2)return
        area.setPointerCapture(e.pointerId)
        dragging=!pointers.size&&divider.contains(e.target)?e.pointerId:null
        pointers.set(e.pointerId,point=coords(e));refresh()
    }
    area.onpointermove=e=>{
        point=coords(e)
        if(!pointers.has(e.pointerId))return refresh()
        if(dragging===e.pointerId){
            ratio=clamp(point.x/canvas.width,0,1);refresh()
            pointers.set(e.pointerId,point)
            return
        }
        const old=[...pointers.values()]
        pointers.set(e.pointerId,point)
        const next=[...pointers.values()]
        const factor=next.length===2?dist(next)/Math.max(1,dist(old)):1
        scale(z*factor,mid(old),mid(next))
    }
    area.onpointerup=area.onlostpointercapture=area.onpointercancel=e=>{
        pointers.delete(e.pointerId)
        if(e.pointerId===dragging)dragging=null
    }
    area.onwheel=e=>{e.preventDefault();scale(z*Math.exp(-clamp(e.deltaY,-120,120)*.004),coords(e))}
    canvas.ondblclick=e=>z===1?layout(true):scale(1,coords(e))
    divider.onkeydown=e=>{
        if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
            e.preventDefault()
            ratio=e.key==='Home'?0:e.key==='End'?1:clamp(ratio+(e.key==='ArrowLeft'?-.02:.02),0,1)
            refresh()
        }
    }
    const observer=new ResizeObserver(()=>layout())
    try{
        const done=panel(base(title),body,[],'pixel-panel')
        layout(true);observer.observe(area)
        await done
    }finally{
        observer.disconnect()
        cancelAnimationFrame(request)
        body.remove()
    }
}

export function attachImage(host,image,title,original){
    const open=()=>inspectImage(image,title,original)
    const button=btn('ZoomIn',tr('查看原始像素','View original pixels'),open,'','pixel-open square',16)
    if(!original){image.ondblclick=guard(open);image.title=tr('双击查看原始像素','Double-click for native pixels')}
    host.append(button)
    return button
}
