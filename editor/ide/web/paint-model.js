import {tr} from './project-language.js'
import {initial,inspectGraph,pins,validName} from './paint-schema.js'

export const outputId='$output'
export const presets={base:tr('当前参数','Current settings'),stripe:tr('金线青釉','Gold celadon'),marble:tr('矿石纹','Mineral'),mosaic:tr('拼花瓷砖','Mosaic tile'),halo:tr('发光圆环','Emissive ring')}
export const sockets=['a','b','c']
export const position=(n,i)=>({x:n.x??(i%4)*236,y:n.y??Math.floor(i/4)*156})
export const cardWidth=178,cardHeight=112

export function recipe(name,props){
    const nodes=[]
    function put(id,op,value,...links){
        const n={id,op}
        if(value!==null)n.value=value
        links.forEach((v,i)=>{n[sockets[i]]=v})
        nodes.push(n)
        return id
    }
    const g={size:128,nodes,outputs:{}}
    const out=g.outputs
    if(name==='base'){
        if(props.albedo_map&&!props.albedo_map.toLowerCase().endsWith('.tvt')){
            put('UV','uv',null)
            put('Image','albedo',null,'UV')
            put('Tint','color',props.color||[.6,.6,.6])
            out.color=put('Layer','multiply',null,'Image','Tint')
        }else if(!props.albedo_map)out.color=put('Base','color',props.color||[.6,.6,.6])
        if(!props.metal_rough_map)out.roughness=put('Rough','value',props.roughness??.5)
        if(!nodes.length)put('UV','uv',null)
    }else{
        put('UV','uv',null)
        const warm=name==='marble'||name==='halo'
        put('Base','color',warm?[.035,.052,.12]:[.038,.295,.243])
        put('Vein','color',warm?[.96,.67,.41]:[.93,.554,.185])
        if(name==='stripe'){
            g.size=256
            put('Flutes','wave',18,'UV')
            put('Line','power',23,'Flutes')
            out.metallic='Line'
            if(!props.normal_map)out.height='Flutes'
        }else if(name==='marble'){
            put('Grain','noise',5,'UV')
            put('Depth','value',.3)
            put('Warp','multiply',null,'Grain','Depth')
            put('Flow','add',null,'UV','Warp')
            put('Strata','wave',5,'Flow')
            put('Line','power',9,'Strata')
            out.roughness='Grain'
        }else if(name==='mosaic'){
            put('Rotate','rotate',45,'UV')
            put('Line','checker',6,'Rotate')
            put('Finish','value',.23)
            out.roughness='Finish'
            if(!props.normal_map)out.height='Line'
        }else{
            put('Circle','radial',3,'UV')
            put('Rings','wave',2,'Circle')
            put('Line','power',10,'Rings')
            out.emission=put('Glow','multiply',null,'Vein','Line')
        }
        out.color=put('Tint','mix',null,'Base','Vein','Line')
    }
    arrange(g,props)
    return g
}

/** Keep the original PBR factors on existing connections. A new output owns its channel. */
export function material(base,graph){
    const props=structuredClone(base)
    if(graph){
        for(const key of ['color','roughness','metallic','emission']){
            if(graph.outputs[key]&&!base.surface_graph?.outputs[key])delete props[key]
        }
        props.surface_graph=graph
    }else delete props.surface_graph
    if(!props.normal_map&&!graph?.outputs.height)delete props.normal_scale
    if(!props.occlusion_map&&!graph?.outputs.occlusion)delete props.occlusion_strength
    return props
}

export function arrange(graph,props){
    const {order}=inspectGraph(graph,props,true),layers=[],rank=new Map()
    for(const n of order){
        const r=Math.max(0,...Object.keys(pins(n.op)).map(k=>1+rank.get(n[k])))
        rank.set(n.id,r)
        ;(layers[r]??=[]).push(n)
    }
    layers.forEach((column,i)=>{
        for(const [j,n] of column.entries()){
            n.x=i*234
            n.y=(2*j-column.length+1)*70
        }
    })
}

export function rename(graph,from,to){
    if(!validName(to))throw Error(tr('标识限 64 个字母、数字或下划线，首位不能是数字','Use up to 64 letters, digits or underscores. Start with a letter or underscore'))
    if(graph.nodes.some(n=>n.id===to&&from!==to))throw Error(tr('标识已存在','ID already exists'))
    for(const n of graph.nodes){
        if(n.id===from)n.id=to
        for(const key of sockets)if(n[key]===from)n[key]=to
    }
    for(const key of Object.keys(graph.outputs))if(graph.outputs[key]===from)graph.outputs[key]=to
    return to
}

export function remove(graph,id){
    if(graph.nodes.length<2)throw Error(tr('要移除整张图，请选择「移除节点图」','Choose Remove graph to delete the entire graph'))
    const ref=graph.nodes.find(n=>sockets.some(k=>n[k]===id))
    if(ref)throw Error(tr('节点 ','Node ')+ref.id+tr(' 仍在使用它，请先重新连接',' still uses it. Reconnect it first'))
    graph.nodes=graph.nodes.filter(n=>n.id!==id)
    for(const [k,name] of Object.entries(graph.outputs))if(name===id)delete graph.outputs[k]
    return outputId
}

export function insert(graph,op,point,selected,copy=false){
    const nodes=graph.nodes
    const name=op[0].toUpperCase()+op.slice(1)
    let id=name
    for(let i=2;nodes.some(n=>n.id===id);i++)id=name+i
    const chosen=nodes.find(n=>n.id===selected)||nodes.at(-1)
    const n=copy?{...structuredClone(chosen),id}:{id,op}
    const uv=nodes.find(t=>t.op==='uv')
    if(!copy){
        if(Object.hasOwn(initial,op))n.value=structuredClone(initial[op])
        for(const [k,label] of Object.entries(pins(op))){
            const source=label==='UV'?uv||chosen:k==='b'?nodes.find(t=>t!==chosen)||chosen:chosen
            n[k]=source.id
        }
    }
    n.x=Math.round(point.x);n.y=Math.round(point.y)
    while(nodes.some((t,i)=>Math.abs(position(t,i).x-n.x)<cardWidth&&Math.abs(position(t,i).y-n.y)<cardHeight))
        n.y+=136
    graph.nodes.push(n)
    return id
}
