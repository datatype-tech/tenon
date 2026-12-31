import {tr} from './project-language.js'
import {specialize,differences} from './surface-params.js'
import {checkedJSON} from './json-data.js'
import {maps,validate,same,materials,shared,primitive,imported,surfaceSource,fresh} from './surface-data.js'
import {relative,linked} from './structure.js'

export const suffix='.material.json'
export const assetPath=path=>path?.startsWith('assets/')&&path.endsWith(suffix)

export function resource(path,value){
    if(!path.startsWith('assets/')||!value||value.startsWith('/')||/[:\\\x00-\x1f\x7f]/.test(value)||
       value.includes('//')||new TextEncoder().encode(value).length>4095)throw Error(tr('请指定有效的材质资源相对路径','Enter a valid relative material path'))
    const parts=path.split('/').slice(0,-1)
    for(const item of value.split('/')){
        if(item==='..'){
            if(parts.length<2)throw Error(tr('材质资源路径超出 assets 目录','Material path outside assets'))
            parts.pop()
        }else if(item&&item!=='.')parts.push(item)
    }
    return parts.join('/')
}

/** Override static inputs only. The graph's outputs and virtual texture budget come from the root. */
function replaceMaps(parent,changes,path){
    const result={...parent}
    for(const [key,value] of Object.entries(changes)){
        const current=parent[key]
        if(!current||/\.tvt$/i.test(current)||typeof value!=='string'||/\.tvt$/i.test(value))
            throw Error(tr('需要父材质已有的静态贴图 · ','Expected an existing static parent map · ')+key)
        resource(path,value)
        result[key]=value
    }
    return result
}

/** Resolve the saved parent first, then overlay the declaring file's constants and static maps.
 * @param lookup Returns the source text at a normalized asset path.
 * @param info Optional direct parent metadata for inspector edits and dependency links.
 */
export function readAsset(text,path,lookup,info={}){
    const files=new Set(),layers=[]
    for(;;){
        if(files.has(path))throw Error(tr('材质循环引用 · ','Material inheritance cycle · ')+path)
        if(layers.length>8)throw Error(tr('材质继承超过 8 层','Material inheritance exceeds 8 levels'))
        files.add(path)
        const doc=documentAt(text,path)
        if(!Object.hasOwn(doc,'parent')){
            const {version,...props}=doc
            for(const key of Object.keys(maps))if(Object.hasOwn(props,key)){
                if(typeof props[key]!=='string')
                    throw Error(tr('材质贴图需使用文件路径 · ','Use a file path for the material map · ')+key)
                resource(path,props[key])
            }
            let value=validate(props)
            info.ancestors=Array.from(files).slice(1)
            while(layers.length){
                const node=layers.pop()
                const parent=rebase(value,path,node.path)
                if(!layers.length)info.parent=parent
                value=specialize(replaceMaps(parent,node.maps,node.path),node.patch)
                path=node.path
            }
            return value
        }
        if(typeof doc.parent!=='string'||!doc.parent.endsWith(suffix)||
            Object.keys(doc).some(key=>!['version','parent','params'].includes(key)&&!Object.hasOwn(maps,key)))
            throw Error(tr('实例只允许指定父材质、参数和静态贴图','Specify a parent material, parameters and static maps only'))
        const parent=resource(path,doc.parent)
        const changes=Object.fromEntries(Object.entries(doc).filter(([k])=>Object.hasOwn(maps,k)))
        if(!layers.length){
            info.external=parent
            info.reference=doc.parent
            info.maps=Object.keys(changes)
        }
        layers.push({path,maps:changes,patch:JSON.stringify(doc.params)})
        path=parent
        text=lookup?.(parent)
    }
}

function documentAt(text,path){
    if(typeof text!=='string')throw Error(tr('找不到材质文件 · ','Material file missing · ')+path)
    if(new TextEncoder().encode(text).length>65536)throw Error(tr('材质文件超过 64 KiB','Material exceeds 64 KiB'))
    const doc=checkedJSON(text,tr('材质','Material'))
    if(!doc||doc.version!==1)throw Error(tr('材质文件需要 version 1','Material files require version 1'))
    return doc
}

/** Preserve a relative parent reference even after the last override is removed. */
export function encodeAsset(props,path,info,lookup){
    const doc={version:1}
    if(info?.external){
        doc.parent=info.reference
        const changes={}
        for(const key of Object.keys(maps))if(!same(info.parent[key],props[key]))changes[key]=props[key]
        Object.assign(doc,changes)
        const patch=differences(replaceMaps(info.parent,changes,path),props)
        if(patch)doc.params=JSON.parse(patch)
    }else Object.assign(doc,validate(props))
    const text=JSON.stringify(doc,null,2)+'\n'
    readAsset(text,path,lookup)
    return text
}

export function rebase(props,from,to){
    const next=structuredClone(props)
    for(const key of Object.keys(maps)){
        if(next[key])next[key]=relative(to,resource(from,next[key]))
    }
    return next
}

/** Reuse a preceding declaration where possible. Multiple meshes share a
 * single imported file and each TML patch still has one undo boundary. */
export function linkedSource(view,path,objects){
    if(!assetPath(path))throw Error(tr('请选择工程的 .material.json 文件','Select a .material.json file in this project'))
    const file=relative(view.path,path)
    const items=objects.map(n=>view.entries.get(n))
    for(const n of items){
        if(!primitive(n)&&!imported(n))throw Error(tr('当前选择包含不能绑定材质的实体','Some selected entities do not support materials'))
    }
    const existing=materials(view).find(n=>n.values.material_file&&!n.values.material_params&&resource(view.path,n.values.material_file)===path&&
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
