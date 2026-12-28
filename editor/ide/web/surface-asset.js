import {checkedJSON} from './json-data.js'
import {maps,validate,materials,shared,primitive,imported,surfaceSource,fresh} from './surface-data.js'
import {relative,linked} from './structure.js'

export const suffix='.material.json'
export const assetPath=path=>path?.startsWith('assets/')&&path.endsWith(suffix)

export function resource(path,value){
    if(!path.startsWith('assets/')||!value||value.startsWith('/')||/[:\\\x00-\x1f\x7f]/.test(value)||
       value.includes('//')||new TextEncoder().encode(value).length>4095)throw Error('请指定有效的材质资源相对路径')
    const parts=path.split('/').slice(0,-1)
    for(const item of value.split('/')){
        if(item==='..'){
            if(parts.length<2)throw Error('材质资源路径超出 assets 目录')
            parts.pop()
        }else if(item&&item!=='.')parts.push(item)
    }
    return parts.join('/')
}

export function readAsset(text,path){
    if(typeof text!=='string')throw Error('找不到材质文件 · '+path)
    if(new TextEncoder().encode(text).length>65536)throw Error('材质文件超过 64 KiB')
    const doc=checkedJSON(text,'材质')
    if(!doc||doc.version!==1)throw Error('材质文件需要 version 1')
    const {version,...props}=doc
    for(const key of Object.keys(maps))if(Object.hasOwn(props,key)){
        if(typeof props[key]!=='string')throw Error('材质贴图需使用文件路径 · '+key)
        resource(path,props[key])
    }
    return validate(props)
}

export function encodeAsset(props,path){
    const text=JSON.stringify({version:1,...validate(props)},null,2)+'\n'
    readAsset(text,path)
    return text
}

export function rebase(props,from,to){
    const next=structuredClone(props)
    for(const key of Object.keys(maps)){
        if(next[key])next[key]=relative(to,resource(from,next[key]))
    }
    return next
}

// Reuse a preceding declaration where possible. Multiple meshes share a
// single imported file and each TML patch still has one undo boundary.
export function linkedSource(view,path,objects){
    if(!assetPath(path))throw Error('请选择工程的 .material.json 文件')
    const file=relative(view.path,path)
    const items=objects.map(n=>view.entries.get(n))
    for(const n of items){
        if(!primitive(n)&&!imported(n))throw Error('当前选择包含不能绑定材质的实体')
    }
    const existing=materials(view).find(n=>n.values.material_file&&resource(view.path,n.values.material_file)===path&&
        !linked(view,n.name)&&items.every(item=>n.start<item.start))
    const id=path.split('/').at(-1).slice(0,-suffix.length).replace(/\W/g,'_')
    const stem=/^[a-zA-Z_]\w*$/.test(id)?id.slice(0,90):'Finish'
    const name=existing?.name||(view.entries.has(stem)?fresh(view,stem):stem)
    const args={mode:existing?'bind':'variant',objects,name,source:existing?.name,props:{},file}
    if(!objects.length)args.mode='new'
    const text=existing&&!objects.length?view.text:surfaceSource(view,args)
    return {text,name}
}

export function linkedPath(view,n){
    if(!shared(n)||!n.values.material_file)return
    return resource(view.path,n.values.material_file)
}
