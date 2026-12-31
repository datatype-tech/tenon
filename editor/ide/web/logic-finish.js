import {tr} from './project-language.js'
import {splice} from './structure.js'
import {patchProperties,shared,primitive,defaults,channels} from './surface-data.js'
import {linkedPath} from './surface-asset.js'
import {differences,specialize} from './surface-params.js'
import {surfaceFields,textureFields,sourceKey,nodeRef,constantFields} from './logic-surface.js'
import {factor} from './paint-schema.js'

/** Resolve the stable output names of one simulated tick. A streamed target may be absent. */
export function signals(view,outputs,available){
    const rows=[]
    for(const [key,value] of outputs){
        const dot=key.indexOf('.')
        const name=key.slice(0,dot),field=key.slice(dot+1)
        if(dot<1)continue
        const entity=view?.entries.get(name)
        if(field==='material'){
            const valid=primitive(entity)&&(value===''||shared(view.entries.get(value)))
            rows.push({key,name,field,value,target:valid?entity:null})
            continue
        }
        if(textureFields.has(field)){
            const valid=shared(entity)&&(value===''||value===name||
                shared(view.entries.get(value))&&(!available||available(view.entries.get(value),field)))
            rows.push({key,name,field,value,target:valid?entity:null})
            continue
        }
        const input=nodeRef(field)
        if(!surfaceFields.has(field)&&!input)continue
        const material=entity?.values.material
        const source=primitive(entity)&&material?view.entries.get(material):entity
        let target=shared(source)||primitive(source)?source:null
        if(target&&input&&available&&!available(target,field)){
            const alternate=primitive(entity)?view.entries.get(outputs.get(name+'.material')):null
            if(!shared(alternate)||!available(alternate,field))target=null
        }
        rows.push({key,name,field,value,target})
    }
    return rows
}

/** Channel assignments must preserve the other two components, even when a graph sets their defaults. */
function assign(props,field,value){
    const ref=nodeRef(field)
    if(ref){
        if(!constantFields(props).includes(field))return
        const node=props.surface_graph.nodes.find(item=>item.id===ref.name)
        if(ref.component<0)node.value=value
        else node.value[ref.component]=value
        return
    }
    const [key,channel]=field.split('.')
    if(!channel){
        props[key]=value
        return
    }
    const color=factor(props,'color',defaults.color)
    if(key==='color'&&props.pattern&&props.pattern!=='none'&&!props.tint)props.tint=[...color]
    const base=key==='tint'?props.tint||color:factor(props,key,defaults[key])
    const changed=[...base]
    changed['rgb'.indexOf(channel)]=value
    props[key]=changed
}

/** Move a late declaration above its earliest temporary user, retaining all channel edits.
 * Source coordinates and the in-memory project stay unchanged.
 */
function orderBindings(chars,edits,moves){
    const changes=[]
    for(const [material,start] of moves){
        const inside=[],outside=[]
        for(const [a,b,text] of edits){
            if(a>=material.body&&b<material.end)inside.push([a-material.start,b-material.start,text])
            else outside.push([a,b,text])
        }
        edits=outside
        const copy=splice(chars.slice(material.start,material.end),inside)
        changes.push([material.start,material.end,''],[start,start,copy+'\n'])
    }
    return splice(chars,[...edits,...changes])
}

/** Resolve switches before scalar edits, mirroring the render preparation order. */
function assignments(view,rows,chars,edits,moves){
    const selected=new Map()
    for(const row of rows){
        if(!row.target||row.field!=='material'||!row.value)continue
        const mesh=row.target,source=view.entries.get(row.value)
        selected.set(row.name,source)
        if(source.start>mesh.start)moves.set(source,Math.min(mesh.start,moves.get(source)??Infinity))
        if(mesh.values.material!==row.value)patchProperties(chars,mesh,{material:row.value},edits)
    }
    const groups=new Map()
    for(const row of rows){
        if(!row.target||row.field==='material')continue
        if(textureFields.has(row.field)){
            if(row.value){
                const key=sourceKey(row.field)
                const data=row.value===row.name?{}:{[key]:row.value}
                patchProperties(chars,row.target,data,edits,[key])
            }
            continue
        }
        const target=selected.get(row.name)||row.target
        if(!groups.has(target))groups.set(target,[])
        groups.get(target).push(row)
    }
    return groups
}

/** Merge aliases into one edit per declaration. Keep texture paths relative to their original asset.
 * @param view Frozen outline of the current, unsaved scene.
 * @param rows Enabled outputs in engine application order.
 * @param read Access to the saved parent, without modifying the asset tab.
 */
export function signalPreview(view,rows,read){
    const chars=Array.from(view.text),edits=[]
    const moves=new Map()
    const groups=assignments(view,rows,chars,edits,moves)
    for(const [target,items] of groups){
        const path=linkedPath(view,target)
        const parent=path?read(path):null
        const data=parent?specialize(parent,target.values.material_params):channels(target.values)
        const props=structuredClone(data)
        for(const row of items)assign(props,row.field,row.value)
        if(parent){
            const raw=differences(parent,props)
            const values=raw===undefined?{}:{material_params:raw}
            patchProperties(chars,target,values,edits,['material_params'])
        }else{
            const changed=Object.keys(props).filter(key=>JSON.stringify(data[key])!==JSON.stringify(props[key]))
            patchProperties(chars,target,props,edits,changed)
        }
    }
    if(!view.path)throw Error(tr('请先打开关卡','Open a level first'))
    return orderBindings(chars,edits,moves)
}
