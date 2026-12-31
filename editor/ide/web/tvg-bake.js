import {tr,$,state as S,act,api,el,span,icon,base,bytes,input,dirty,tabFor,toast,log} from './core.js'
import {panel} from './dialogs.js'

export const bakeLabel=tr('生成分页网格','Bake paged mesh')

function choices(path,meta,body,confirm){
    const choose=el('select','bake-parts')
    const destination=input(tr('目标路径','Output path'))
    const message=span('','bake-note small')
    const part=el('label','stack'),target=el('label','stack')
    destination.className='bake-output mono'
    const taken=new Set([...S.files.keys()].map(key=>key.normalize().toLowerCase()))
    const exists=value=>taken.has(value.normalize().toLowerCase())
    const count=new Set(meta.parts.map(p=>p.part)).size
    for(const {part:id,name,triangles} of meta.parts){
        const label='#'+id+'   '+name+'  ·  '+triangles.toLocaleString()+tr(' 三角形',' triangles')
        choose.add(new Option(label,String(id)))
    }
    const validate=()=>{
        const value=destination.value.trim()
        const bad=!/^assets\/.+\.tvg$/.test(value)||exists(value)
        const hint=tr('生成独立的静态网格，放置后可选择材质。','Creates a static mesh. Assign its material after placement.')
        const issue=exists(value)?tr('文件已存在，请更换名称。','Choose an unused name.'):
            tr('请在 assets/ 下指定新的 .tvg 文件。','Choose a new .tvg file under assets/.')
        message.classList.toggle('bake-error',bad)
        message.textContent=bad?issue:hint
        confirm.disabled=bad
    }
    let suggestion=''
    choose.onchange=()=>{
        if(!destination.value||destination.value===suggestion){
            const stem=path.replace(/\.(glb|gltf)$/,'')+(count>1?'_part'+choose.value:'')
            suggestion=stem+'.tvg'
            for(let i=2;exists(suggestion);i++)suggestion=stem+'_'+i+'.tvg'
            destination.value=suggestion
        }
        validate()
    }
    part.append(span(tr('网格部件','Mesh part'),'sub'),choose)
    target.append(span(tr('保存到工程','Save to project'),'sub'),destination)
    destination.oninput=validate
    destination.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)confirm.click()}
    body.append(part,target,message)
    choose.onchange()
    choose.focus()
    return ()=>({path,part:Number(choose.value),output:destination.value.trim(),revision:meta.revision})
}

/** Bake from the same saved inputs used for inspection. Never overwrite a prior TVG. */
export async function bakeMesh(path){
    const saved=()=>{
        if(dirty(tabFor(path)))throw Error(tr('先保存模型再生成分页网格','Save the model before baking'))
    }
    saved()
    const body=el('div','bake-body stack'),source=el('div','row bake-source')
    const hint=span(tr('正在读取部件…','Reading mesh parts…'),'bake-note')
    source.append(icon('Box',17),span(base(path),'truncate fill'),span('TVG1','mono'))
    body.append(source,hint)
    const pending=panel(bakeLabel,body,[['',tr('取消','Cancel')],['bake',bakeLabel,'primary','Layers']],'bake-dialog')
    const submit=$('modal').querySelector('[data-answer=bake]')
    submit.disabled=true
    let payload
    const controller=new AbortController()
    void api('cluster',{path},controller.signal).then(meta=>{
        if(!body.isConnected||controller.signal.aborted)return
        if(!meta.canBake||!meta.parts.length){
            hint.classList.add('bake-error')
            hint.textContent=tr('请选择不含动画、蒙皮或形变的静态模型。','Choose a static model without animation, skinning or morph targets.')
            return
        }
        hint.remove()
        payload=choices(path,meta,body,submit)
    }).catch(error=>{
        if(controller.signal.aborted)return
        hint.classList.add('bake-error')
        hint.textContent=error.message
    })
    const action=await pending
    controller.abort()
    if(action!=='bake'||!payload)return
    saved()
    const job=payload()
    toast(tr('正在生成分页网格 · ','Baking paged mesh · ')+base(job.output))
    const result=await api('cluster',job)
    await act.refresh()
    await act.open(result.path)
    const message=tr('已生成分页网格 · ','Paged mesh created · ')+result.path+' · '+bytes(result.size)
    log(message)
    toast(message)
}
