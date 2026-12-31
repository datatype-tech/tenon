import {tr,state as S,act,api,btn,el,span,file,guard} from './core.js'
import {animation,resolve,linked} from './structure.js'
import {propose} from './changes.js'

const catalog=new WeakMap()
export function rememberMesh(path,mesh) {
    const entry=file(path)
    if(entry)catalog.set(entry,mesh)
}
export async function readMesh(entry){
    if(!catalog.has(entry)){
        const {model}=await api('model',{path:entry.path,width:320})
        catalog.set(entry,model.mesh)
    }
    return catalog.get(entry)
}
function config(box,n,clips){
    const src=n.values
    const select=el('select'),speed=el('input'),offset=el('input'),loop=el('input')
    select.id='clip-choice'
    select.add(new Option(tr('绑定姿势','Bind pose'),''))
    for(const c of clips)select.add(new Option(c.name,c.name))
    select.value=src.clip||''
    const label=span('','muted small')
    function row(title,field){
        const item=el('label','field')
        item.append(span(title),field)
        box.append(item)
    }
    function numeric(control,id,value,step,min,max) {
        Object.assign(control,{id,type:'number',step,min,max,value,required:true})
    }
    numeric(speed,'clip-speed',src.speed??1,'any',-100,100)
    numeric(offset,'clip-offset',src.offset??0,'any',0,1e8)
    loop.id='clip-loop';loop.type='checkbox';loop.checked=src.loop??true
    row(tr('片段','Clip'),select)
    row(tr('速度','Speed'),speed)
    row(tr('偏移 / 秒','Offset / s'),offset)
    row(tr('循环','Loop'),loop)
    function signal(){
        const clip=clips.find(c=>c.name===select.value)
        label.textContent=clip?tr('片段时长 ','Clip duration ')+clip.duration.toFixed(3)+tr(' 秒',' s'):tr('使用模型的初始姿势','Use the original model pose')
        for(const c of [speed,offset,loop])c.disabled=!clip
    }
    select.onchange=()=>{offset.value=0;signal()}
    signal()
    box.append(label,btn('Check',tr('应用动作','Apply motion'),()=>{
        if(!speed.reportValidity()||!offset.reportValidity())return
        const motion={clip:select.value,speed:+speed.value,offset:+offset.value,loop:loop.checked}
        return propose(view=>animation(view,n.name,motion,src.src),n.name)
    },tr('应用动作','Apply motion'),'solid',14))
}
export function clipFields(root,n,group) {
    if(!n.values.src||linked(S.scene,n.name))return
    const entry=file(resolve(S.scene.path,n.values.src))
    if(!act.model(entry))return
    const known=catalog.get(entry)
    if(known&&!known.clips.length)return
    const box=group(root,'Film',tr('动画片段','Animation clips'),n.values.clip||'')
    const block=box.parentNode
    if(known){config(box,n,known.clips);return}
    block.open=!!n.values.clip
    async function load(){
        if(!block.open||!block.isConnected||box.firstChild)return
        box.append(span(tr('正在读取模型…','Reading model…'),'muted small'))
        try{
            const mesh=await readMesh(entry)
            if(!block.isConnected)return
            box.replaceChildren()
            if(mesh.clips.length)config(box,n,mesh.clips)
            else box.append(span(tr('模型没有动画片段','No animation clips in this model'),'muted small'))
        }catch(e){
            box.replaceChildren(span(e.message,'error small'),btn('RefreshCw',tr('重新获取','Reload'),()=>{
                box.replaceChildren();return load()
            },tr('重试','Retry'),'solid'))
        }
    }
    block.ontoggle=guard(load)
    queueMicrotask(guard(load))
}
