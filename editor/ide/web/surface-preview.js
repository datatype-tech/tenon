import {tr,el,btn,icon,span,api,clamp,debounce,download} from './core.js'
import {compareMaterial} from './surface-compare.js'
import {shapes,lights,studio} from './surface-studio.js'
import {finishes} from './surface-library.js'
import {surfaceSource,same} from './surface-data.js'

export function createPreview(v,host){
    const bar=el('div','mat-bar row'),area=el('div','mat-frame fill'),img=el('img')
    const loader=el('div','mat-loader row'),feedback=span('','mat-error'),meta=span('','mat-meta mono')
    let shape='sphere',light='soft',photo=false,rotation=0,tilt=0,prev,disposed=false
    let running=false,queued=false,serial=0,drag,rendered='',src,request
    const wait=debounce(render,260)
    const title=el('div','mat-line row'),grid=el('div','mat-finishes scroller')
    feedback.hidden=true
    img.draggable=false;img.alt=tr('光追材质预览','Ray-traced material preview');img.hidden=true
    const save=btn('Download',tr('下载材质预览','Download preview'),()=>download(src,((v.standalone?v.name:v.source)||v.name||'Surface')+'.png'),'','square',14)
    save.disabled=true
    const picker=el('select','mat-light')
    picker.setAttribute('aria-label',tr('预览照明','Preview lighting'))
    for(const [id,name] of Object.entries(lights))picker.append(new Option(name,id))
    picker.onchange=()=>{light=picker.value;schedule()}
    const quality=btn('Sparkles',tr('四采样路径追踪','4-sample path tracing'),()=>{photo=!photo;schedule()},tr('精细','Fine'),'mat-quality',14)
    const buttons=Object.entries(shapes).filter(([key])=>!(v.standalone||v.compact)||key!=='scene').map(([key,[glyph,name]])=>{
        const button=btn(glyph,name,()=>{
            if(shape===key)return
            shape=key
            schedule()
        },name,'mat-shape',14)
        button.dataset.shape=key
        return button
    })
    const reset=btn('RotateCcw',tr('重置预览视角','Reset preview camera'),()=>{tilt=rotation=0;schedule()},'','square',14)
    bar.append(...buttons,el('i','fill'),picker,quality)
    const controls=el('div','row mat-view-tools')
    controls.append(reset,save)
    area.append(img,meta,controls,loader,feedback)
    title.append(icon('SwatchBook',15),span(tr('材质预设','Material presets')),el('i','fill'),span(tr('替换表面参数和贴图','Replace surface settings and maps'),'muted small'))
    const samples=(v.compact?[]:finishes).map(([name,props],i)=>{
        const b=btn(null,name,()=>v.replace(structuredClone(props)),name,'mat-swatch')
        const image=el('img')
        image.draggable=false;image.alt='';image.src='finish-'+i+'.png'
        b.prepend(image);b.dataset.finish=i
        grid.append(b)
        return b
    })
    const footer=el('div','mat-shelf stack')
    footer.append(title,grid)
    host.append(bar,area)
    if(!v.compact)host.append(footer)
    const comparison=compareMaterial(v,host,area,schedule)
    function updateSamples(){
        footer.hidden=comparison.sync()
        samples.forEach((b,i)=>b.setAttribute('aria-pressed',same(v.props,finishes[i][1])))
    }
    function schedule(now=false){
        serial++;queued=true;save.disabled=true
        comparison.hide()
        buttons.forEach(b=>b.setAttribute('aria-pressed',b.dataset.shape===shape))
        quality.setAttribute('aria-pressed',photo)
        const world=shape==='scene'
        reset.disabled=picker.disabled=world
        area.classList.toggle('world',world)
        feedback.hidden=true
        loader.hidden=false
        loader.replaceChildren(icon('LoaderCircle',14),span(photo?tr('路径追踪中','Path tracing'):tr('正在更新','Updating')))
        delete img.dataset.sample
        wait.cancel()
        if(now)render()
        else wait()
    }
    async function render(){
        if(disposed||running||!queued)return
        running=true;queued=false
        const id=serial
        try{
            feedback.textContent=''
            const view=v.view
            const world=shape==='scene'
            const text=world?surfaceSource(view,v.plan()):studio(v.standalone?'TenonFinish.tnm':view.path,v.props,shape,light,rotation,tilt)
            const job={path:view.path,text,photo,width:640,force:true,swatch:true}
            if(world&&view.camera)job.camera=view.camera
            const key=JSON.stringify(job)
            if(!src||rendered!==key){
                request=new AbortController()
                const result=await api('scene',job,request.signal)
                request=null
                if(disposed||id!==serial)return
                const href=result.blob?URL.createObjectURL(result.blob):'data:image/png;base64,'+result.image
                prev=src;src=href;rendered='';img.src=href;img.hidden=false
                await img.decode()
                if(prev?.startsWith('blob:'))URL.revokeObjectURL(prev)
                prev=null
                if(disposed||id!==serial)return
                meta.textContent=(result.model?.backend||'CPU')+'  ·  '+img.naturalWidth+' × '+img.naturalHeight+
                    '  ·  '+(photo?'4 spp':'1 spp')
                img.dataset.shape=shape;img.dataset.engine=result.model?.backend||'CPU'
                rendered=key
            }
            if(comparison.active()){
                const source=world?surfaceSource(view,{...v.plan(),params:undefined}):
                    studio(v.standalone?'TenonFinish.tnm':view.path,v.parent,shape,light,rotation,tilt)
                request=new AbortController()
                await comparison.show({...job,text:source},request.signal,()=>!disposed&&id===serial)
                if(disposed||id!==serial)return
            }
            img.dataset.sample=id
            feedback.hidden=true;save.disabled=false
        }catch(e){
            if(!disposed&&id===serial){
                feedback.textContent=e.message
                feedback.hidden=false
            }
        }finally{
            running=false;request=null
            if(!disposed&&id===serial)loader.hidden=true
            if(!disposed&&queued)wait()
        }
    }
    area.onpointerdown=e=>{
        if(shape==='scene'||e.button!==0||e.target.closest('button'))return
        e.preventDefault()
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,tilt,rotation}
        area.setPointerCapture(e.pointerId)
    }
    area.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return
        rotation=clamp(drag.rotation-(e.clientX-drag.x)*.18,-25,25)
        tilt=clamp(drag.tilt+(e.clientY-drag.y)*.17,-8,32)
        schedule()
    }
    area.onlostpointercapture=()=>{drag=null}
    area.ondblclick=e=>{if(e.target===img)reset.click()}
    function stop(){
        wait.cancel()
        serial++;queued=false
        request?.abort()
        loader.hidden=true
    }
    return {schedule,updateSamples,stop,world:()=>shape==='scene',dispose(){
        disposed=true;stop();comparison.clear()
        for(const href of [src,prev])if(href?.startsWith('blob:'))URL.revokeObjectURL(href)
    }}
}
