import {tr,state as S,act,el,span,btn,fail,base,dir,ext,file,url,fileIcon} from './core.js'
import {clipFields} from './clips.js'
import {chooser,menu} from './dialogs.js'
import {node,assign,resolve} from './structure.js'
import {propose} from './changes.js'

const labels={material_file:tr('材质文件','Material file'),src:tr('模型','Model'),environment:tr('环境光','Ambient'),irradiance:tr('间接光','Indirect light'),albedo_map:tr('基础色','Base color'),
    metal_rough_map:tr('金属 / 粗糙','Metal / Rough'),normal_map:tr('法线','Normal'),emissive_map:tr('自发光','Emission'),occlusion_map:tr('遮蔽','Occlusion'),opacity_map:tr('透明度','Opacity')}
const maps=Object.keys(labels).filter(k=>k.endsWith('_map'))
const shapes=['material','cube','box','bevel','plane','sphere','ring','torus','triangle','cylinder']
const kind=key=>key==='src'?'Box':key==='irradiance'?'Aperture':'Image'
const shape=n=>n.values.mesh||n.values.type
const role=(n,key)=>key==='src'?({terrain:tr('地形','Terrain'),effect:tr('特效','FX')}[shape(n)]||labels.src):labels[key]
const inAssets=path=>path.startsWith('assets/')
function keys(n){
    const v=n.values,type=v.mesh||v.type
    if(v.material_file)return []
    if(type==='terrain'||type==='effect'||type==='paged')return ['src']
    if(type==='model')return ['src','opacity_map']
    if(type==='sky')return ['environment','irradiance']
    return !v.material&&shapes.includes(type)?maps:[]
}
const valid=(f,key,n)=>{
    if(!f||!inAssets(f.path)||f.kind==='dir')return false
    if(key==='src'){
        if(shape(n)==='paged')return act.paged(f)
        if(shape(n)==='terrain')return f.path.endsWith('.terrain.json')
        if(shape(n)==='effect')return f.path.endsWith('.tnfx')
        return act.model(f)
    }
    if(key==='environment')return ext(f.path)==='hdr'
    if(key==='irradiance')return ext(f.path)==='tgi'
    return ['jpg','jpeg','png','tga','bmp'].includes(ext(f.path))||(key!=='opacity_map'&&ext(f.path)==='tvt')
}
function check(view,name,key,path){
    const n=node(view,name)
    if(!keys(n).includes(key))throw Error(tr('实体没有这个资源字段','This entity has no such asset field'))
    if((path&&!valid(file(path),key,n))||(!path&&key==='src'))throw Error(tr('请选择适用的资源 · ','Choose a compatible asset · ')+role(n,key))
    return assign(view,name,key,path)
}
function bindAsset(name,key,path) {
    return propose(view=>check(view,name,key,path),name)
}
function pick(name,key) {
    const n=node(S.scene,name)
    chooser(tr('设置','Set ')+role(n,key)+' · '+name,q=>[...S.files.values()]
        .filter(f=>valid(f,key,n)&&f.path.toLowerCase().includes(q.toLowerCase()))
        .sort((a,b)=>a.path.localeCompare(b.path))
        .map(f=>({label:base(f.path),detail:dir(f.path),node:fileIcon(f,15),run:()=>bindAsset(name,key,f.path)})),
        tr('搜索工程资源','Search project assets'))
}
function chooseSlot(anchor,available,select) {
    if(available.length===1)return select(available[0])
    menu(anchor,[tr('选择资源字段','Choose asset field'),...available.map(key=>[kind(key),labels[key],()=>select(key)])])
}
export function dropTarget(element,fn,extra) {
    const mime='application/x-tenon-path'
    const match=transfer=>transfer.types.includes(mime)||(extra&&transfer.types.includes(extra))
    element.ondragover=e=>{
        if(!match(e.dataTransfer))return
        e.preventDefault();e.stopPropagation()
        e.dataTransfer.dropEffect=e.dataTransfer.types.includes(mime)?'copy':'move'
        element.classList.add('over')
    }
    element.ondragleave=e=>{if(!element.contains(e.relatedTarget))element.classList.remove('over')}
    element.ondrop=e=>{
        element.classList.remove('over')
        if(!match(e.dataTransfer))return
        e.preventDefault();e.stopPropagation()
        const path=e.dataTransfer.getData(mime),f=file(path)
        if(path&&!f)return
        /** Read DataTransfer during the event. Browsers revoke its contents afterwards. */
        try{Promise.resolve(fn(f,e)).catch(fail)}
        catch(error){fail(error)}
    }
}
export async function applyResource(f,name,anchor){
    if(f?.path.endsWith('.material.json'))return act.useMaterial(f.path,name)
    if(!name||!S.scene)throw Error(tr('请先选择一个实体','Select an entity first'))
    if(S.tab?.path!==S.scene.path||S.tab.mode==='source')await act.open(S.scene.path,'visual')
    const n=node(S.scene,name)
    const target=act.model(f)||f.path.endsWith('.terrain.json')||f.path.endsWith('.tnfx')?name:n.values.material||name
    const receiver=node(S.scene,target)
    const slots=keys(receiver).filter(key=>valid(f,key,receiver))
    if(!slots.length)throw Error(tr('当前实体不能使用此资源 · ','Incompatible asset for this entity · ')+base(f.path))
    return chooseSlot(anchor,slots,key=>bindAsset(target,key,f.path))
}
export function bindings(root,name,group) {
    const n=node(S.scene,name)
    const choices=keys(n)
    const filled=Object.keys(labels).filter(key=>typeof n.values[key]==='string'&&n.values[key])
    if(!choices.length&&!filled.length)return
    const refs=group(root,'Link',tr('资源引用','Asset references'),String(filled.length))
    for(const key of filled) {
        const value=n.values[key]
        const path=resolve(S.scene.path,value),row=el('div','row binding')
        row.dataset.slot=key
        const f=file(path)
        const title=f?f.path:value
        const link=btn(f?.kind==='image'?null:kind(key),title,()=>f?act.open(path):act.references(S.scene.path),
            base(value),'asset-link fill',14)
        if(f?.kind==='image'){
            const picture=el('img')
            picture.loading='lazy';picture.alt='';picture.src=url('media',path,{tile:1})
            link.prepend(picture)
        }
        link.prepend(span(role(n,key),'muted small'))
        row.append(link)
        if(choices.includes(key)){
            row.append(btn('FolderOpen',tr('替换','Replace ')+role(n,key),()=>pick(name,key),'','tiny',14))
            if(key!=='src')row.append(btn('X',tr('清除','Clear')+labels[key],()=>bindAsset(name,key,''),'','tiny',13))
            dropTarget(row,f=>bindAsset(name,key,f.path))
        }
        refs.append(row)
    }
    const remaining=choices.filter(key=>!filled.includes(key))
    if(remaining.length) {
        const add=btn('Plus',tr('绑定资源','Bind asset'),()=>chooseSlot(add,remaining,key=>pick(name,key)),
            remaining.length===1?tr('添加','Add ')+role(n,remaining[0]):tr('添加贴图','Add texture'),'solid',14)
        if(!filled.length&&n.values.type!=='material'&&n.values.type!=='sky')refs.parentNode.open=false
        refs.append(add)
    }
    if(shape(n)==='model'&&choices.includes('src'))clipFields(root,n,group)
    if(choices.length)dropTarget(refs,(f,e)=>applyResource(f,name,e))
}
