import {tr} from './project-language.js'

/** Runtime switches always select a static or streamed image of the same kind. */
export const textureFields=new Map([
    ['albedo_map',tr('基础色','Base color')],
    ['metal_rough_map',tr('金属与粗糙度','Metallic and roughness')],
    ['emissive_map',tr('自发光','Emission')],
    ['normal_map',tr('法线','Normal')],
    ['occlusion_map',tr('环境遮蔽','Ambient occlusion')]
])
export const sourceKey=slot=>slot.slice(0,-4)+'_source'

const graphSlots={albedo_map:['color','opacity'],metal_rough_map:['metallic','roughness'],
    emissive_map:['emission'],normal_map:['height'],occlusion_map:['occlusion']}

/** A connected output yields a static image even without a file-backed map. */
export function hasImage(props,slot){
    if(!textureFields.has(slot))return false
    const file=props[slot]
    if(file)return typeof file==='string'
    return graphSlots[slot].some(key=>!!props.surface_graph?.outputs?.[key])
}

const rgb=(field,title)=>['r','g','b'].map(name=>[field+'.'+name,title+' · '+name.toUpperCase()])

/** Keep named scalar inputs in the same units as the material editor. */
export const surfaceFields=new Map([
    ...rgb('color',tr('基础色','Base color')),
    ['metallic',tr('金属度','Metallic')],
    ['roughness',tr('粗糙度','Roughness')],
    ['transmission',tr('透射率','Transmission')],
    ['ior',tr('折射率','IOR')],
    ...rgb('emission',tr('自发光','Emission')),
    ['scale',tr('缩放','Scale')],
    ...rgb('tint',tr('染色','Tint')),
    ['amount',tr('图案强度','Pattern strength')]
])

/** Fields use node.Name for a scalar and node.Name.r, .g or .b for a color component. */
export function nodeRef(field){
    const match=/^node\.([A-Za-z_][A-Za-z0-9_]{0,63})(?:\.([rgb]))?$/.exec(field)
    if(!match||match[0]!==field)return null
    return {name:match[1],component:match[2]?'rgb'.indexOf(match[2]):-1}
}

/** Walk back from the connected outputs. Ignore unused branches and repeated shared nodes. */
export function constantFields(props){
    const graph=props?.surface_graph
    if(!graph?.nodes)return []
    const nodes=new Map(graph.nodes.map(node=>[node.id,node]))
    const used=new Set(),todo=Object.values(graph.outputs)
    while(todo.length){
        const key=todo.pop(),node=nodes.get(key)
        if(!node||used.has(key))continue
        used.add(key)
        for(const socket of ['a','b','c'])if(node[socket])todo.push(node[socket])
    }
    const result=[]
    for(const node of graph.nodes){
        if(!used.has(node.id))continue
        const field='node.'+node.id
        if(node.op==='value')result.push(field)
        if(node.op==='color')for(const color of 'rgb')result.push(field+'.'+color)
    }
    return result
}

export function surfaceTitle(field){
    const ref=nodeRef(field)
    if(!ref)return surfaceFields.get(field)
    const suffix=ref.component>=0?' · '+'RGB'[ref.component]:''
    return tr('节点 · ','Node · ')+ref.name+suffix
}

/** The debugger displays clamped runtime values even when the signal overshoots. */
export function surfaceValue(field,input){
    if(nodeRef(field))return Math.max(-1024,Math.min(1024,input))
    if(field==='ior')return Math.max(1,Math.min(4,input))
    if(field==='scale')return Math.max(.000001,Math.min(1e4,input))
    return Math.max(0,Math.min(field.startsWith('emission.')?1e4:1,input))
}
