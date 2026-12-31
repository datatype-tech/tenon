/** Map a library from a second actor without opening any path from the motion replay itself. */
import {tr,btn,span} from './core.js'
import {field,toggle} from './rig-input.js'
import {resolve} from './rig-data.js'
import {editMappings} from './rig-transfer.js'
import {readMatch} from './match-data.js'

function current(v,data){
    if(!v.current()||v.data!==data)throw Error(tr('动作库已更改，请重试','The library changed. Please retry.'))
}

/** Infer the kind of association from the two resolved model paths, including unsaved drafts. */
export async function connect(v,path,link){
    const data=v.data
    const other=readMatch(await v.documents.text(path))
    if(other.libraries?.length)throw Error(tr('请关联独立动作库','Link an independent library'))
    if(resolve({path},other.model)!==resolve(v.tab,data.model))link.transfer={}
    else if(other.root!==data.root)throw Error(tr('同模型动作库需共用运动根节点','Use a shared root for the same model'))
    current(v,data)
    v.edit(d=>{(d.libraries??=[]).push(link)})
}

async function mapChannels(v,path,i){
    const data=v.data
    v.pause(false)
    const text=await v.documents.text(path)
    const other=readMatch(text)
    const model=await v.preview.load(resolve({path},other.model))
    const target=await v.preview.load(resolve(v.tab,data.model))
    current(v,data)
    const edited=await editMappings(data.libraries[i].transfer,model,target,data)
    if(!edited)return
    if(await v.documents.text(path)!==text)throw Error(tr('来源已更改，请重试','The linked library changed. Please retry.'))
    current(v,data)
    if(edited.bones)delete edited.bones[data.root]
    v.edit(d=>{d.libraries[i].transfer=edited})
}

export function transferFields(v,box,i,path){
    const item=v.data.libraries[i]
    const spec=item.transfer
    if(!spec||!path)return
    const update=fn=>v.edit(d=>fn(d.libraries[i].transfer))
    const index=' · '+(i+1)
    const scale=field(box,tr('位移倍率','Motion scale')+index,spec.ratio??1,
        value=>update(t=>{t.ratio=value}),[0,10000,'any'])
    scale.title=tr('只缩放源动画的根位移。片段中的显式速度保持原值。',
        'Scales root motion only. Authored velocities remain in metres per second.')
    toggle(box,tr('重定向表情','Retarget expressions')+index,spec.face??true,on=>update(t=>{
        t.face=on
        if(!on)delete t.shapes
    }))
    const caption=tr('通道映射','Channel mapping')
    const button=btn('ListTree',caption+index,()=>mapChannels(v,path,i),caption+' · '+item.name,'solid action',14)
    button.setAttribute('aria-label',caption+index)
    box.append(button)
    if(v.valid&&v.pose?.bakedClips&&v.data.libraries.findIndex(r=>r.transfer)===i){
        const p=v.pose
        box.append(span(tr('重定向合计 ','Retargeted ')+p.bakedClips+tr(' 个片段 · ',' clips · ')+
            (p.bakedBytes/1024).toFixed(1)+' KiB','small muted'))
    }
}
