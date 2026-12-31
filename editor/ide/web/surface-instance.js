import {tr,el,icon,span,btn,base,ext,file,url,state as S} from './core.js'
import {relative,resolve} from './structure.js'
import {same,alpha,alphaValue,maps} from './surface-data.js'

/** List authored image inputs without offering streamed maps or graph output rewiring. */
function pictureInputs(root,v,section,tracked,choose){
    const slots=Object.keys(maps).filter(key=>v.parent[key]&&ext(v.parent[key])!=='tvt')
    if(!slots.length)return
    const images=new Map()
    for(const f of S.files.values()){
        if(f.kind==='dir'||!f.path.startsWith('assets/')||
            !['png','jpg','jpeg','bmp','tga'].includes(ext(f.path)))continue
        try{images.set(relative(v.view.path,f.path),f.path.slice(7))}catch{}
    }
    const box=section(root,v,tr('静态贴图','Static textures'),'Image',true)
    for(const key of slots){
        const inherited=v.parent[key],current=v.props[key]
        const options=Object.fromEntries(images)
        options[inherited]=tr('继承 · ','Inherit · ')+base(inherited)
        if(!Object.hasOwn(options,current))options[current]=current
        tracked(box,key,current!==inherited,()=>v.set({[key]:inherited}),where=>{
            const row=choose(where,maps[key],key,current,options,value=>v.set({[key]:value}))
            const path=resolve(v.view.path,current)
            row.querySelector('select').title=path
            if(file(path)?.kind==='image'){
                const thumb=el('img')
                thumb.alt=base(path);thumb.title=path;thumb.src=url('media',path,{tile:1})
                row.append(thumb)
            }
        })
    }
}

/** Edit PBR factors, graph inputs and a saved child material's own images.
 * @param v Material draft with the parent already rebased to this level.
 */
export function instanceFields(root,v,{section,color,slider,choose}){
    const original=v.parent
    const title=el('div','mat-parent row')
    const note=span(base(v.external),'fill truncate mono')
    note.title=v.external
    const resetAll=btn('RotateCcw',tr('全部继承源材质','Inherit all values'),()=>v.replace(structuredClone(original)),
        tr('全部继承','Reset all'),'solid',13)
    resetAll.disabled=same(v.props,original)
    title.append(icon('Link',15),note,resetAll)
    root.append(title)

    function tracked(where,key,changed,reset,render){
        const box=el('div','mat-param stack')
        box.classList.toggle('custom',changed)
        where.append(box)
        render(box)
        const row=box.querySelector('.mat-field')
        const back=btn('RotateCcw',tr('恢复继承 · ','Inherit · ')+key,reset,'','tiny',13)
        back.disabled=!changed
        back.dataset.inherit=key
        row.append(back)
    }
    if(v.standalone)pictureInputs(root,v,section,tracked,choose)
    const constants=original.surface_graph?.nodes.filter(n=>n.op==='value'||n.op==='color')||[]
    if(constants.length){
        const inputs=section(root,v,tr('节点常量','Graph constants'),'GitFork',true)
        for(const source of constants){
            const node=v.props.surface_graph?.nodes.find(n=>n.id===source.id&&n.op===source.op)
            if(!node)continue
            const key='node-'+node.id
            function patch(value){
                const graph=structuredClone(v.props.surface_graph)
                graph.nodes.find(n=>n.id===node.id).value=value
                v.patch({surface_graph:graph})
            }
            const input={...v,props:{[key]:node.value},patch:data=>patch(data[key])}
            tracked(inputs,key,!same(source.value,node.value),()=>{patch(structuredClone(source.value));v.commit()},box=>{
                if(node.op==='color')color(box,input,key,node.id,-1024,1024)
                else slider(box,input,key,node.id,Math.min(0,node.value),Math.max(1,node.value),.001,1024,-1024)
            })
        }
    }
    let factors=section(root,v,tr('表面参数','Surface factors'),'Palette',true)
    function field(key,name,...limits){
        const reset=()=>{
            const changes={[key]:structuredClone(original[key])}
            if(key==='attenuation_distance'&&!original[key])changes.attenuation_color=undefined
            v.set(changes)
        }
        tracked(factors,key,!same(original[key],v.props[key]),reset,box=>{
            if(key==='alpha')choose(box,name,key,alphaValue(v.props),alpha,value=>v.set({alpha:value}))
            else if(['color','emission','tint','attenuation_color'].includes(key))color(box,v,key,name)
            else slider(box,v,key,name,...limits)
        })
    }
    field('color',tr('基础色','Base color'))
    field('metallic',tr('金属度','Metallic'))
    field('roughness',tr('粗糙度','Roughness'))
    field('transmission',tr('透射率','Transmission'))
    field('ior',tr('折射率','IOR'),1,4)
    field('emission',tr('自发光','Emission'))
    field('scale',tr('缩放','Scale'),.000001,10,'any',1e4)
    if(original.pattern&&original.pattern!=='none'||'tint' in v.props||'amount' in v.props){
        field('tint',tr('染色','Tint'))
        field('amount',tr('强度','Strength'))
    }
    const props=v.props
    factors=section(root,v,tr('透光与表面细节','Transmission and detail'),'Layers',false)
    if(props.normal_map||props.surface_graph?.outputs?.height)
        field('normal_scale',tr('法线强度','Normal scale'),0,4,.01,32)
    if(props.occlusion_map||props.surface_graph?.outputs?.occlusion)
        field('occlusion_strength',tr('遮蔽强度','Occlusion'))
    field('attenuation_color',tr('透光色','Attenuation'))
    field('attenuation_distance',tr('参考厚度','Thickness'),.000001,4,'any',1e38)
    field('alpha',tr('透明模式','Alpha mode'))
    if(alphaValue(props)!=='opaque'||'opacity' in props)field('opacity',tr('不透明度','Opacity'))
    if(alphaValue(props)==='mask'||'cutoff' in props)field('cutoff',tr('裁切阈值','Alpha cutoff'))
    root.append(span(tr('橙色标注本实例覆盖的参数。其他值跟随父材质。','Orange marks local overrides. Other values follow the source.'),
        'mat-inherit-hint small muted'))
}
