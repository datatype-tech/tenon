import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'
import {validate,same} from './surface-data.js'

const fields=new Set(['color','tint','emission','roughness','metallic','transmission','ior','scale','amount',
    'normal_scale','occlusion_strength','attenuation_color','attenuation_distance','alpha','opacity','cutoff'])
const constant=n=>n.op==='value'||n.op==='color'
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
export const instanceMode=mode=>mode==='instance'||mode==='override'

/** Apply a level's sparse parameter set to a fresh copy. Input maps stay relative to the parent. */
export function specialize(parent,raw){
    const result=structuredClone(parent)
    if(raw===undefined)return result
    if(typeof raw!=='string'||new TextEncoder().encode(raw).length>16384)
        throw Error(tr('材质实例参数应为 16 KiB 内的 JSON 文本','Material parameters require JSON text within 16 KiB'))
    const params=checkedJSON(raw,tr('材质实例','Material instance'))
    if(!object(params)||!Object.keys(params).length)throw Error(tr('实例参数不能为空','Empty material parameters'))
    for(const [key,value] of Object.entries(params)){
        if(key==='nodes'){
            if(!object(value)||!Object.keys(value).length||Object.keys(value).length>64)
                throw Error(tr('需要 1 至 64 个节点参数','Expected 1 to 64 node parameters'))
            for(const [id,arg] of Object.entries(value)){
                const node=result.surface_graph?.nodes.find(n=>n.id===id)
                if(!node||!constant(node))throw Error(tr('找不到材质常量 · ','Missing material constant · ')+id)
                node.value=arg
            }
        }else{
            if(!fields.has(key))throw Error(tr('不能覆盖材质参数 · ','Unsupported parameter · ')+key)
            result[key]=value
        }
    }
    return validate(result)
}

/** Store changes to named constants and factors only. Reject graph rewiring or map edits
 * instead of silently losing the draft when switching from a local copy.
 */
export function differences(parent,props){
    validate(props)
    const patch={}
    for(const key of fields)if(Object.hasOwn(props,key)&&!same(props[key],parent[key]))patch[key]=props[key]
    const constants=new Map()
    for(const node of props.surface_graph?.nodes||[]){
        if(!constant(node))continue
        const prev=parent.surface_graph?.nodes.find(n=>n.id===node.id)
        if(prev&&!same(node.value,prev.value))constants.set(node.id,node.value)
    }
    if(constants.size)patch.nodes=Object.fromEntries(constants)
    const raw=Object.keys(patch).length?JSON.stringify(patch):undefined
    if(!same(specialize(parent,raw),props))
        throw Error(tr('实例只覆盖常量和表面参数。请还原其他更改或新建副本。','Instances only override constants and factors. Restore other changes or create a copy.'))
    return raw
}

/** A new instance reuses normal creation and binding, including model slots and undo. */
export function surfacePlan(v){
    const {objects,slot,mode,name,source,props}=v
    if(!instanceMode(mode))return {objects,slot,mode,name,source,props}
    const params=differences(v.parent,props)
    const action=mode==='override'?mode:objects.length?'variant':'new'
    return {objects,slot,name,source,props:{},mode:action,file:v.entry().values.material_file,params}
}
