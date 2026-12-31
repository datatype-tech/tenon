import {tr,el,span,icon,blank,demo,base} from './core.js'
import {split} from './graphics-split.js'
import {workerURL} from './project-language.js'
import {attachImage} from './image-view.js'
import {filters} from './graphics-data.js'

function copy(image,w,h,canvas=el('canvas')){
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    const scale=Math.max(w/image.naturalWidth,h/image.naturalHeight)
    const width=image.naturalWidth*scale,height=image.naturalHeight*scale
    ctx.drawImage(image,(w-width)/2,(h-height)/2,width,height)
    return ctx.getImageData(0,0,w,h)
}
function paint(canvas,image){
    canvas.width=image.width;canvas.height=image.height
    canvas.getContext('2d').putImageData(image,0,0)
}
export function preview(host,view,scene,thumbs){
    const area=el('div','gfx-stage fill'),box=el('div','gfx-screen')
    const input=el('canvas','gfx-input'),output=el('canvas','gfx-output')
    const label=span('','gfx-label')
    box.append(input,output,span(tr('原图','Original'),'gfx-original'),label)
    const compare=split(box,view)
    const note=span('','gfx-scene row')
    const status=blank('LoaderCircle',tr('正在载入光追快照','Loading ray-traced snapshot'))
    area.append(status)
    host.append(area)
    let worker,disposed=false,ready=false,busy=false,last,ratio=16/9,next=0
    const resize=new ResizeObserver(()=>{
        const w=Math.min(area.clientWidth,area.clientHeight*ratio)
        box.style.width=w+'px';box.style.height=w/ratio+'px'
    })
    function fail(message){
        ready=false
        worker?.terminate()
        if(!disposed)area.replaceChildren(blank('Image',tr('静帧对比不可用','Still comparison unavailable'),message))
    }
    function send(){
        if(!ready||!last||busy)return
        busy=true
        worker.postMessage(last)
    }
    function update(strength=view.data?.strength??75){
        const {filter='off',aa}=view.data||{}
        const style=Object.keys(filters).indexOf(filter),fxaa=aa==='fxaa'
        label.textContent=(filters[filter]||tr('原色','Unfiltered'))+(fxaa?' · FXAA':'')
        compare(view.tab.compare!==false&&(style!==0||fxaa))
        if(last?.strength===strength&&last.style===style&&last.fxaa===fxaa)return
        last={style,strength,fxaa,id:++next}
        send()
    }
    async function load(){
        if(!scene?.photo){
            area.replaceChildren(blank('Image',tr('尚无场景快照','No scene snapshot'),tr('先打开一个关卡即可在此对比滤镜效果。','Open a level to compare filter effects.')))
            return
        }
        const img=new Image()
        img.src=scene.photo
        await img.decode()
        if(disposed)return
        const scale=Math.min(1,1920/img.naturalWidth,1080/img.naturalHeight)
        const w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale))
        ratio=w/h
        const frame=copy(img,w,h,input),thumbnail=copy(img,192,108)
        const src=demo?'./game/looks-worker.js':'./looks-worker.js'
        worker=new Worker(workerURL(src,import.meta.url),{type:'module'})
        worker.onerror=()=>fail(tr('无法启动滤镜处理线程','Could not start the filter worker'))
        worker.onmessage=({data})=>{
            if(disposed)return
            if(data.error){fail(data.error);return}
            if(data.samples){
                data.samples.forEach((image,i)=>paint(thumbs[i],image))
                ready=true;send()
                return
            }
            busy=false
            if(data.id!==next){send();return}
            paint(output,data.image)
            output.dataset.pass=data.id
            output.dataset.style=Object.keys(filters)[last.style]
            output.dataset.strength=last.strength
            output.dataset.fxaa=last.fxaa
            if(!box.isConnected){
                note.append(icon('Camera',13),span(base(scene.path),'truncate'),span(w+' × '+h,'mono'))
                area.replaceChildren(box,note)
                attachImage(area,output,base(scene.path).replace(/\.tnm$/i,'')+'-look.png',input)
                resize.observe(area)
            }
        }
        worker.postMessage({frame,thumbnail},[frame.data.buffer,thumbnail.data.buffer])
    }
    load().catch(e=>fail(e.message))
    return {update,dispose(){disposed=true;resize.disconnect();worker?.terminate()}}
}
