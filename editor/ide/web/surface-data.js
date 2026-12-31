import {tr} from './project-language.js'
import {inspectGraph,parseGraph} from './paint-schema.js'
import {node,linked,splice,checkName} from './structure.js'

export const patterns={none:tr('无','None'),tile:tr('方砖','Tiles'),wood:tr('木纹','Wood'),stone:tr('岩石','Rocks'),strata:tr('层理','Strata'),moss:tr('苔藓','Moss')}
export const maps={albedo_map:tr('基础色','Base color'),metal_rough_map:tr('金属 / 粗糙','Metal / Rough'),normal_map:tr('法线','Normal'),occlusion_map:tr('遮蔽','Occlusion'),
    emissive_map:tr('自发光','Emission'),opacity_map:tr('透明度','Opacity')}
export const alpha={opaque:tr('不透明','Opaque'),blend:tr('混合','Blend'),mask:tr('裁切','Mask')}
export const defaults={color:[.6,.6,.6],roughness:.5,metallic:0,transmission:0,ior:1.5,
    emission:[0,0,0],attenuation_color:[1,1,1],attenuation_distance:1,
    normal_scale:1,occlusion_strength:1,opacity:1,cutoff:.5,pattern:'none',scale:1,amount:1}
export const mipKeys=['mip_kib','mip_blocks','mip_pixels','mip_focus','mip_feedback']
export const keys=[...Object.keys(defaults),'tint','alpha','surface_graph',...Object.keys(maps),...mipKeys]
const shapes=new Set(['sphere','plane','triangle','torus','box','cube','bevel','ring','cylinder','paged'])
const own=(object,key)=>Object.hasOwn(object,key)
export function same(left,right){
    if(left&&right&&typeof left==='object'&&typeof right==='object'&&!Array.isArray(left)&&!Array.isArray(right))
        return Object.keys(left).length===Object.keys(right).length&&Object.keys(left).every(k=>own(right,k)&&same(left[k],right[k]))
    return JSON.stringify(left)===JSON.stringify(right)
}
export const primitive=n=>!!n&&n.values.type!=='material'&&n.values.type!=='model'&&shapes.has(n.values.mesh||n.values.type)
export const imported=n=>n?.values.type==='model'||n?.values.mesh==='model'
export const shared=n=>n?.values.type==='material'
export const channels=values=>Object.fromEntries(keys.filter(k=>own(values,k)).map(k=>[k,k==='surface_graph'?parseGraph(values[k]):values[k]]))
export const users=(view,name)=>view.nodes.filter(n=>n.values.material===name).map(n=>n.name)
export const materials=view=>view.nodes.filter(shared)
export function targets(view,names){
    return names.filter(name=>{
        const entry=view.entries.get(name)
        return (primitive(entry)||imported(entry))&&!linked(view,name)
    })
}
/** Group only the decoder's children. Names can be truncated or collide with
 * user entities, so walk parent handles up to the first TML declaration. */
export function modelSlots(view,models){
    if(!models.length)return []
    const table=new Map(models.map(name=>[name,new Map()]))
    for(const n of view.model?.entities||[]){
        if(n.kind!=='model'||!Number.isInteger(n.properties.source_slot))continue
        let parent=n
        while(parent&&parent.handle>=view.model.declarations)parent=view.handles.get(parent.parent)
        const slots=table.get(parent?.name)
        if(!slots)continue
        const id=n.properties.source_slot
        if(!slots.has(id))slots.set(id,[])
        slots.get(id).push(n.properties.label||n.name)
    }
    const names=[...table.values()]
    return [...names[0].keys()].sort((a,b)=>a-b).filter(id=>names.every(slots=>slots.has(id)))
        .map(id=>[id,names.flatMap(slots=>slots.get(id))])
}
export function fresh(view,root='Surface'){
    let n=1
    const taken=new Set(view.nodes.map(item=>item.name))
    const prefix=root.slice(0,88)
    while(taken.has(prefix+n))n++
    return prefix+n
}
export function alphaValue(props){
    if(props.alpha)return props.alpha
    if(props.surface_graph?.outputs?.opacity||props.opacity_map||props.cutoff!==undefined)return 'mask'
    return props.opacity!==undefined?'blend':'opaque'
}
export function validate(data){
    const vector=(v,max)=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&n>=0&&n<=max)
    for(const [key,v] of Object.entries(data)){
        if(!keys.includes(key))throw Error(tr('未知材质参数 · ','Unknown material property · ')+key)
        let ok
        if(key==='surface_graph'){inspectGraph(v,data);continue}
        if(own(maps,key))ok=typeof v==='string'&&!/[\u0000-\u001f]/.test(v)
        else if(key==='alpha'||key==='pattern')ok=typeof v==='string'&&own(key==='alpha'?alpha:patterns,v)
        else if(['attenuation_color','mip_focus','color','tint'].includes(key))ok=vector(v,1)
        else if(key==='emission')ok=vector(v,1e4)
        else if(key==='normal_scale')ok=Number.isFinite(v)&&v>=0&&v<=32
        else if(key==='ior')ok=Number.isFinite(v)&&v>=1&&v<=4
        else if(key==='attenuation_distance')ok=Number.isFinite(v)&&v>=1e-6&&v<=1e38
        else if(key==='scale')ok=Number.isFinite(v)&&v>0&&v<=1e4
        else if(mipKeys.includes(key))ok=Number.isInteger(v)&&v>=(['mip_pixels','mip_feedback'].includes(key)?0:1)&&
            v<=({mip_feedback:1,mip_pixels:8192,mip_kib:131072,mip_blocks:256})[key]
        else ok=Number.isFinite(v)&&v>=0&&v<=1
        if(!ok)throw Error(tr('材质参数超出范围 · ','Material value out of range · ')+key)
    }
    if(data.attenuation_color&&!data.attenuation_distance)throw Error(tr('请填写透光色对应的参考厚度','Set a reference thickness for the attenuation color'))
    if(own(data,'normal_scale')&&!data.normal_map&&!data.surface_graph?.outputs?.height)throw Error(tr('法线强度需要法线贴图','Normal strength requires a normal map'))
    if(own(data,'occlusion_strength')&&!data.occlusion_map&&!data.surface_graph?.outputs?.occlusion)throw Error(tr('遮蔽强度需要遮蔽贴图','Occlusion strength requires an occlusion map'))
    if(data.opacity_map&&!data.albedo_map)throw Error(tr('透明贴图需要相同尺寸的基础色贴图','An opacity map needs a base color map of the same size'))
    if(mipKeys.some(k=>own(data,k))&&!Object.keys(maps).some(k=>k!=='opacity_map'&&data[k]?.toLowerCase().endsWith('.tvt')))
        throw Error(tr('流送参数需要 TVT 贴图，请先清除流送参数','Streaming needs a TVT map. Clear streaming settings first'))
    return data
}

const literal=(key,v)=>JSON.stringify(key==='surface_graph'?JSON.stringify(v):v)
export const literals=props=>Object.entries(props).map(([k,v])=>k+'='+literal(k,v)+';').join(' ')
export function patchProperties(chars,n,wanted,edits,fields=[...keys,'material']){
    if(chars[n.body-1]!=='{')throw Error(tr('实体位置已更改，请刷新场景','Entity moved. Refresh the scene'))
    const add={}
    for(const key of fields){
        const span=n.spans[key],has=own(wanted,key)
        if(!span){
            if(has)add[key]=wanted[key]
            continue
        }
        const [start,end]=span
        if(start<n.body||end<=start||end>=n.end)throw Error(tr('无法定位材质参数 · ','Cannot locate material property · ')+key)
        if(has){
            const current=key==='surface_graph'?parseGraph(n.values[key]):n.values[key]
            if(!same(current,wanted[key]))edits.push([start,end,literal(key,wanted[key])])
            continue
        }
        const [a,b]=n.assignments?.[key]||[]
        if(!(a>=n.body&&a<=start&&b>end&&b<n.end&&chars[b-1]===';'&&chars.slice(a,a+key.length).join('')===key))
            throw Error(tr('请刷新关卡后再移除参数 · ','Refresh the level before removing a property · ')+key)
        let from=a,to=b
        const line=chars.lastIndexOf('\n',a-1)+1,after=chars.indexOf('\n',b)
        if(after>=0&&!chars.slice(line,a).join('').trim()&&!chars.slice(b,after).join('').trim()){
            from=line;to=after+1
        }else if(chars[a-1]===' '&&a>n.body)from--
        edits.push([from,to,''])
    }
    if(Object.keys(add).length)edits.push([n.body,n.body,' '+literals(add)+' '])
}

/** One parsed scene, one source transaction. Always emit a new declaration
 * before existing users. Binding never moves a source past an unrelated entity. */
export function surfaceSource(view,{mode,name,source,props,objects,slot=null,file,params}){
    validate(props)
    const chars=Array.from(view.text),edits=[]
    const entry=source?node(view,source,true):null
    const bind=['bind','variant','inline'].includes(mode)
    if(!['edit','bind','variant','inline','new','original','override'].includes(mode))throw Error(tr('未知的材质操作','Unknown material action'))
    if((bind||mode==='original')&&(!objects.length||objects.length>64||new Set(objects).size!==objects.length))
        throw Error(tr('请先选择 1 到 64 个可编辑的几何体','Select 1 to 64 editable meshes'))
    if(mode==='original'){
        for(const name of objects){
            const n=node(view,name,true)
            if(!imported(n))throw Error(tr('只能还原导入模型的材质','Only imported model materials can be restored'))
            patchProperties(chars,n,{},edits,['material','material_slot'])
        }
    }else if(mode==='new'||mode==='variant'){
        checkName(view,name)
        const root=node(view,'Game')
        if(chars[root.body-1]!=='{')throw Error(tr('无效的关卡开头','Invalid level header'))
        if(file&&(!file.endsWith('.material.json')||Object.keys(props).length))throw Error(tr('材质文件与局部参数冲突','Material file conflicts with local properties'))
        const ref={material_file:file}
        if(params!==undefined)ref.material_params=params
        const fields=file?literals(ref):literals(props)
        const text='entity '+name+' { type=material; '+fields+' }'
        edits.push([root.body,root.body,'\n    '+text+'\n'])
    }else if(mode==='override'){
        if(!shared(entry)||!entry.values.material_file)throw Error(tr('实例必须引用材质文件','Instances need a material file'))
        patchProperties(chars,entry,params===undefined?{}:{material_params:params},edits,['material_params'])
    }else if(mode==='edit'||mode==='bind'){
        if(!entry||!shared(entry)&&(!primitive(entry)||entry.values.material)||mode==='bind'&&!shared(entry))
            throw Error(tr('请先选择材质或未绑定的几何体','Select a material or an unbound mesh'))
        if(entry.values.material_file){
            if(mode!=='bind')throw Error(tr('请打开材质文件以编辑表面，或另存为局部副本','Open the material file to edit its surface or save a local copy'))
        }else patchProperties(chars,entry,props,edits)
    }
    if(bind)for(const object of objects){
        const n=node(view,object,true)
        if(mode==='bind'&&entry.start>=n.start)throw Error(tr('共享材质要声明在物体之前。可改用「新建并绑定」。','Declare shared materials before objects or choose Create and bind.'))
        const wanted={material:mode==='variant'?name:source}
        if(imported(n)){
            if(mode==='inline')throw Error(tr('导入模型需要共享材质','Imported models need shared materials'))
            if(slot!==null){
                if(!Number.isInteger(slot)||slot<0||slot>255)throw Error(tr('请指定有效的模型材质槽','Choose a valid model material slot'))
                wanted.material_slot=slot
            }
            /** Keep the original model's opacity map and its source slot intact. */
            patchProperties(chars,n,wanted,edits,['material','material_slot'])
        }else if(primitive(n))patchProperties(chars,n,mode==='inline'?props:wanted,edits)
        else throw Error(tr('不能为该实体分配材质 · ','Cannot assign a material to this entity · ')+object)
    }
    return splice(chars,edits.sort(([a,b],[c,d])=>a-c||b-d))
}
