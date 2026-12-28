import {state as S,act,el,span,btn,fail,base,dir,ext,file,url,fileIcon} from './core.js'
import {clipFields} from './clips.js'
import {chooser,menu} from './dialogs.js'
import {node,assign,resolve} from './structure.js'
import {propose} from './changes.js'

const labels={material_file:'材质文件',src:'模型',environment:'环境光',irradiance:'间接光',albedo_map:'基础色',
    metal_rough_map:'金属 / 粗糙',normal_map:'法线',emissive_map:'自发光',occlusion_map:'遮蔽',opacity_map:'透明度'}
const maps=Object.keys(labels).filter(k=>k.endsWith('_map'))
const shapes=['material','cube','box','bevel','plane','sphere','ring','torus','triangle','cylinder']
const kind=key=>key==='src'?'Box':key==='irradiance'?'Aperture':'Image'
const inAssets=path=>path.startsWith('assets/')
function keys(n){
    const v=n.values,type=v.mesh||v.type
    if(v.material_file)return []
    if(type==='model')return ['src','opacity_map']
    if(type==='sky')return ['environment','irradiance']
    return !v.material&&shapes.includes(type)?maps:[]
}
const valid=(f,key)=>{
    if(!f||!inAssets(f.path)||f.kind==='dir')return false
    if(key==='src')return act.model(f)
    if(key==='environment')return ext(f.path)==='hdr'
    if(key==='irradiance')return ext(f.path)==='tgi'
    return ['jpg','jpeg','png','tga','bmp'].includes(ext(f.path))||(key!=='opacity_map'&&ext(f.path)==='tvt')
}
function check(view,name,key,path){
    if(!keys(node(view,name)).includes(key))throw Error('实体没有这个资源字段')
    if((path&&!valid(file(path),key))||(!path&&key==='src'))throw Error('请选择适用的资源 · '+labels[key])
    return assign(view,name,key,path)
}
function bindAsset(name,key,path) {
    return propose(view=>check(view,name,key,path),name)
}
function pick(name,key) {
    chooser('设置'+labels[key]+' · '+name,q=>[...S.files.values()]
        .filter(f=>valid(f,key)&&f.path.toLowerCase().includes(q.toLowerCase()))
        .sort((a,b)=>a.path.localeCompare(b.path))
        .map(f=>({label:base(f.path),detail:dir(f.path),node:fileIcon(f,15),run:()=>bindAsset(name,key,f.path)})),
        '搜索工程资源')
}
function chooseSlot(anchor,available,select) {
    if(available.length===1)return select(available[0])
    menu(anchor,['选择资源字段',...available.map(key=>[kind(key),labels[key],()=>select(key)])])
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
        // Read DataTransfer during the event. Browsers revoke its contents afterwards.
        try{Promise.resolve(fn(f,e)).catch(fail)}
        catch(error){fail(error)}
    }
}
export async function applyResource(f,name,anchor){
    if(f?.path.endsWith('.material.json'))return act.useMaterial(f.path,name)
    if(!name||!S.scene)throw Error('请先选择一个实体')
    if(S.tab?.path!==S.scene.path||S.tab.mode==='source')await act.open(S.scene.path,'visual')
    const n=node(S.scene,name)
    const target=act.model(f)?name:n.values.material||name
    const slots=keys(node(S.scene,target)).filter(key=>valid(f,key))
    if(!slots.length)throw Error('当前实体不能使用此资源 · '+base(f.path))
    return chooseSlot(anchor,slots,key=>bindAsset(target,key,f.path))
}
export function bindings(root,name,group) {
    const n=node(S.scene,name)
    const choices=keys(n)
    const filled=Object.keys(labels).filter(key=>typeof n.values[key]==='string'&&n.values[key])
    if(!choices.length&&!filled.length)return
    const refs=group(root,'Link','资源引用',String(filled.length))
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
            picture.loading='lazy';picture.alt='';picture.src=url('media',path)
            link.prepend(picture)
        }
        link.prepend(span(labels[key],'muted small'))
        row.append(link)
        if(choices.includes(key)){
            row.append(btn('FolderOpen','替换'+labels[key],()=>pick(name,key),'','tiny',14))
            if(key!=='src')row.append(btn('X','清除'+labels[key],()=>bindAsset(name,key,''),'','tiny',13))
            dropTarget(row,f=>bindAsset(name,key,f.path))
        }
        refs.append(row)
    }
    const remaining=choices.filter(key=>!filled.includes(key))
    if(remaining.length) {
        const add=btn('Plus','绑定资源',()=>chooseSlot(add,remaining,key=>pick(name,key)),
            remaining.length===1?'添加'+labels[remaining[0]]:'添加贴图','solid',14)
        if(!filled.length&&n.values.type!=='material'&&n.values.type!=='sky')refs.parentNode.open=false
        refs.append(add)
    }
    if(choices.includes('src'))clipFields(root,n,group)
    if(choices.length)dropTarget(refs,(f,e)=>applyResource(f,name,e))
}
