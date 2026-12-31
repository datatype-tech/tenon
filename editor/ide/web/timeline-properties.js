import {tr} from './project-language.js'
import {surfaceFields,surfaceValue,constantFields,nodeRef,surfaceTitle} from './logic-surface.js'
import {shared,primitive,channels as authored,defaults} from './surface-data.js'
import {linkedPath} from './surface-asset.js'
import {specialize} from './surface-params.js'
import {collections,members} from './timeline-collections.js'
import {factor} from './paint-schema.js'

const vectors=new Set(['color','emission','tint','light'])
const lamps=new Set(['light','point','sun','spot','rect'])
export const propertySpecs={
    color:[tr('颜色','Color'),0,1],emission:[tr('自发光','Emission'),0,1e4],
    tint:[tr('染色','Tint'),0,1],light:[tr('光照','Lighting'),0,1e6],
    opacity:[tr('不透明度','Opacity'),0,1],
    ...Object.fromEntries([...surfaceFields].map(([key,title])=>[key,[title,surfaceValue(key,-1),surfaceValue(key,1e6)]]))
}
/** A timeline may animate a scalar, one linear channel, or a whole color in a single lane. */
function binding(key){
    if(typeof key!=='string'||!key.startsWith('node.'))return
    if(!key.endsWith('.rgb'))return nodeRef(key)
    const ref=nodeRef(key.slice(0,-4))
    if(ref?.component===-1)return {name:ref.name,component:3}
}

export function propertySpec(key){
    if(Object.hasOwn(propertySpecs,key))return propertySpecs[key]
    const ref=binding(key)
    if(!ref)return
    const title=ref.component===3?surfaceTitle(key.slice(0,-4))+' · RGB':surfaceTitle(key)
    return [title,-1024,1024]
}

export const vectorTrack=name=>vectors.has(name)||binding(name)?.component===3
function components(key){
    const ref=binding(key)
    if(ref&&(ref.component===3||ref.component===-1))return [...'rgb'].map(c=>'node.'+ref.name+'.'+c)
    return vectors.has(key)&&key!=='light'?[...'rgb'].map(v=>key+'.'+v):[key]
}

/** Reserve all three axes of a vector track. Accept disjoint scalar lanes, even through mesh aliases. */
export function reserveChannel(occupied,name,key){
    const parts=components(key).map(axis=>name+'\n'+axis)
    if(parts.some(part=>occupied.has(part)))return false
    for(const part of parts)occupied.add(part)
    return true
}

export function target(entry){
    const props=entry.values
    if(shared(entry)||lamps.has(props.type))return entry.name
    if(primitive(entry)||props.type==='terrain'||props.mesh==='terrain')return props.material||entry.name
    return null
}

/** Resolve the current TML binding once for the picker, including aliases sharing an instance. */
export function availableProperties(nodes,tracks,variants=[],sets=new Map()){
    const switched=new Set(variants.map(([name])=>name))
    const names=new Map(nodes.map(entry=>[entry.name,target(entry)]))
    const used=new Set()
    for(const [who,key] of tracks||[])for(const name of members(sets,who))
        reserveChannel(used,names.get(name)||name,key)
    return (entry,props)=>{
        const name=names.get(entry.name)
        if(!name||switched.has(entry.name))return []
        const lamp=lamps.has(entry.values.type)
        const options=Object.entries(propertySpecs)
        if(props&&!lamp)for(const key of constantFields(props)){
            if(key.endsWith('.r')){
                const vector=key.slice(0,-1)+'rgb'
                options.push([vector,propertySpec(vector)])
            }
            options.push([key,propertySpec(key)])
        }
        return options.filter(([key])=>
            (key==='light')===lamp&&components(key).every(axis=>!used.has(name+'\n'+axis)))
    }
}

/** A mesh can switch bindings, or animate its own material. Named material tracks remain independent. */
export function variantTargets(nodes,data){
    const taken=new Set()
    for(const [name] of data.variants||[])taken.add(name)
    const sets=collections(data.collections)
    for(const [who] of data.properties||[])for(const name of members(sets,who))taken.add(name)
    return nodes.filter(entry=>primitive(entry)&&!taken.has(entry.name))
}

export function materialOptions(nodes,value){
    const options=[['',tr('原材质','Original material')]]
    for(const node of nodes||[])if(shared(node))options.push([node.name,node.name])
    if(value&&!options.some(([name])=>name===value))options.push([value,tr('未加载 · ','Absent · ')+value])
    return options
}

/** Load authored factors, never the temporary value of a previously sampled keyframe. */
export function authoredSurface(view,entry,read){
    if(!entry)return {}
    if(lamps.has(entry.values.type))return entry.values
    const name=target(entry)
    const owner=name&&name!==entry.name?view.nodes.find(n=>n.name===name):entry
    if(!owner)throw Error(tr('找不到共享材质 · ','Shared material missing · ')+name)
    const path=linkedPath(view,owner)
    if(path)return specialize(read(path),owner.values.material_params)
    return authored(owner.values)
}

/** Match the renderer's defaults for graph outputs and implicit pattern tints. */
export function seedProperty(props,channel){
    if(channel==='light')return (props.color||[1,1,1]).map(c=>c*(props.intensity??1))
    const ref=binding(channel)
    if(ref){
        const field=ref.component===3?channel.slice(0,-2):channel
        if(!constantFields(props).includes(field))
            throw Error(tr('未连接或类型不符的材质节点 · ','Missing or incompatible material input · ')+channel)
        const value=props.surface_graph.nodes.find(node=>node.id===ref.name).value
        if(ref.component===3)return [...value]
        return ref.component===-1?value:value[ref.component]
    }
    const [key,axis]=channel.split('.')
    const fallback=key==='tint'?factor(props,'color',defaults.color):defaults[key]
    const value=factor(props,key,fallback)
    if(axis)return value['rgb'.indexOf(axis)]
    return Array.isArray(value)?[...value]:value
}
