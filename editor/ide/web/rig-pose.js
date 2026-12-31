import {tr,api,state as S,file,el,icon,span} from './core.js'
import {resolve} from './rig-data.js'

/** One active render plus a replaceable next request. Never display an obsolete pose. */
export function posePreview(v,stage){
    let queued,busy=false,serial=0,closed=false,uri,source,sourceKey
    const image=el('img')
    image.alt=v.motion?tr('动作匹配预览','Motion matching preview'):tr('骨骼控制预览','Rig preview');image.draggable=false
    const status=el('div','rig-pending floating row')
    stage.append(image,status)
    function show(text,failed=false){
        status.replaceChildren(icon(failed?'CircleAlert':'LoaderCircle',14),span(text))
        status.hidden=false;status.classList.toggle('error',failed)
    }
    function picture(result){
        if(uri)URL.revokeObjectURL(uri)
        uri=result.blob&&URL.createObjectURL(result.blob)
        image.src=uri||'data:image/png;base64,'+result.image
        v.pose=result.motion
        v.model=result.model
        v.lens=v.model.camera
        stage.dataset.serial=serial
    }
    async function load(path){
        const stamp=file(path)?.stamp
        if(stamp==null)throw Error(tr('找不到模型 · ','Model missing · ')+path)
        const key=JSON.stringify([path,stamp])
        if(sourceKey===key)return source
        const motion=JSON.stringify({rig:{version:1,controls:[]}})
        const result=await api('model',{path,width:320,shape:'square',motion})
        sourceKey=key
        source={...result.motion,clips:result.model.mesh.clips}
        return source
    }
    async function pump(){
        if(busy||closed)return
        busy=true
        try{
            while(queued&&!closed){
                const {id,rig,clip,time,camera,quick,force,steps}=queued
                queued=null
                if(!quick)show(tr('正在计算姿势','Computing pose'))
                try{
                    const path=resolve(v.tab,rig.model)
                    const job={path,width:quick?320:640,shape:'square'}
                    if(force)sourceKey=null
                    let pair=null
                    if(rig.transfer){
                        job.poseSource=resolve(v.tab,rig.transfer.model)
                        pair=await load(job.poseSource)
                    }
                    if(id!==serial||closed)continue
                    const data=steps?{match:rig,steps}:{rig,clip,time}
                    if(steps&&rig.libraries?.length){
                        const {docs,models}=await v.documents(rig,force)
                        data.libraries=docs
                        if(models.length)job.matchSources=models
                    }
                    if(id!==serial||closed)continue
                    const motion=JSON.stringify({...data,...camera?{camera}:{}})
                    const result=await api('model',{...job,motion})
                    if(id!==serial||closed)continue
                    v.sourceRig=pair
                    v.valid=true
                    picture(result)
                    status.hidden=true
                    v.rendered()
                }catch(error){
                    if(id!==serial||closed)continue
                    v.pause(false)
                    v.valid=false
                    show(error.message,true)
                    if(v.failed)v.failed()
                    else v.layer.draw()
                }
            }
        }finally{busy=false}
    }
    return {
        load,
        get busy(){return busy},
        render(quick=false,force=false,rig=v.data){
            if(!v.data||closed||S.tab!==v.tab)return
            const id=++serial
            queued={id,rig,clip:v.clip,time:v.time,camera:v.camera,quick,force,steps:v.motion?.()}
            stage.dataset.wanted=id
            return pump()
        },
        cancel(){serial++;queued=null;status.hidden=true},
        close(){closed=true;queued=null;if(uri)URL.revokeObjectURL(uri)}
    }
}
