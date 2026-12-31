import {tr,el,span,btn,icon,state as S,file,base,ext,url} from './core.js'
import {resolve,relative} from './structure.js'
import {patterns,alpha,alphaValue,defaults,maps,mipKeys} from './surface-data.js'
import {paintWindow} from './paint-window.js'
import {instanceMode} from './surface-params.js'
import {instanceFields} from './surface-instance.js'
import {factor} from './paint-schema.js'
import {fromHex,toHex} from './surface-library.js'

function section(parent,v,title,glyph,expanded){
    const details=el('details','mat-section')
    const summary=el('summary','row'),box=el('div','stack')
    details.open=v.opened.get(title)??expanded
    details.ontoggle=()=>{if(details.isConnected)v.opened.set(title,details.open)}
    summary.append(icon('ChevronRight',13),icon(glyph,14),span(title,'fill'))
    details.append(summary,box);parent.append(details)
    return box
}
function labeled(container,label,key,input){
    const row=el('div','mat-field row')
    const title=el('label','truncate',label)
    title.htmlFor=input.id='mat-'+key;title.title=key
    row.append(title,input);container.append(row)
    return row
}
function choose(container,label,key,value,options,action){
    const select=el('select','fill')
    select.setAttribute('aria-label',label)
    for(const [id,name] of Object.entries(options))select.append(new Option(name,id))
    select.value=value
    const row=labeled(container,label,key,select)
    select.onchange=()=>action(select.value)
    return row
}
function numeric(min,max,value){
    const n=el('input','mono')
    n.type='number';n.min=min;n.max=max;n.step='any'
    n.value=value
    n.onkeydown=e=>{
        if(e.key==='Enter'){e.preventDefault();n.blur()}
        if(e.key==='Escape'){
            e.preventDefault();e.stopPropagation()
            n.value=value;n.dispatchEvent(new Event('revert'));n.blur()
        }
    }
    return n
}
function slider(root,v,key,name,min=0,max=1,step=.01,limit=max,low=min){
    const value=factor(v.props,key,defaults[key]),range=el('input','fill')
    range.type='range';range.min=min;range.max=max;range.step=step;range.value=value
    const field=numeric(key==='scale'?Number.MIN_VALUE:low,limit,value)
    field.setAttribute('aria-label',name+tr('数值','Value'))
    const row=labeled(root,name,key,range)
    row.append(field)
    range.oninput=()=>{field.value=range.value;v.patch({[key]:range.valueAsNumber})}
    field.oninput=()=>{
        if(!field.checkValidity()||field.value==='')return
        range.value=field.value
        v.patch({[key]:field.valueAsNumber})
    }
    field.addEventListener('revert',()=>v.restoreInputs())
    field.onchange=range.onchange=()=>v.commit()
    field.onblur=()=>{if(!field.checkValidity()||field.value==='')v.commit()}
}
function color(root,v,key,name,min=0,max=key==='emission'?1e4:1){
    const value=factor(v.props,key,key==='tint'?factor(v.props,'color',defaults.color):defaults[key])
    const palette=el('input'),literal=el('input','mat-hex mono')
    palette.type='color'
    palette.value=literal.value=toHex(value)
    literal.maxLength=7;literal.spellcheck=false
    literal.setAttribute('aria-label',name+' sRGB')
    const row=labeled(root,name,key,palette)
    const channels=el('div','mat-linear row')
    const inputs=value.map((n,i)=>{
        const input=numeric(min,max,n)
        const name=key+'.'+'RGB'[i]
        input.setAttribute('aria-label',name)
        input.title=tr('线性 ','Linear ')+name
        input.oninput=()=>{
            if(inputs.some(x=>!x.checkValidity()||x.value===''))return
            const next=inputs.map(x=>x.valueAsNumber)
            palette.value=literal.value=toHex(next)
            change(next)
        }
        input.addEventListener('revert',()=>v.restoreInputs())
        input.onchange=()=>v.commit()
        input.onblur=()=>{if(!input.checkValidity()||input.value==='')v.restoreInputs()}
        channels.append(input)
        return input
    })
    function change(rgb){
        const patch={[key]:rgb}
        if(key==='attenuation_color')patch.attenuation_distance=v.props.attenuation_distance??1
        v.patch(patch)
    }
    palette.oninput=()=>{
        literal.value=palette.value
        const next=fromHex(palette.value)
        inputs.forEach((n,i)=>{n.value=next[i]})
        change(next)
    }
    palette.onchange=()=>v.commit()
    literal.onchange=()=>{
        if(/^#[0-9a-fA-F]{6}$/.test(literal.value)){palette.value=literal.value;palette.oninput()}
        v.commit()
    }
    literal.onkeydown=e=>{if(e.key==='Enter')literal.blur()}
    const expand=btn('SlidersHorizontal',tr('线性 RGB · ','Linear RGB · ')+name,()=>{
        channels.hidden=!channels.hidden
        v.colors.set(key,!channels.hidden)
        expand.setAttribute('aria-pressed',!channels.hidden)
    },'RGB','mat-rgb',13)
    channels.hidden=!v.colors.get(key)
    expand.setAttribute('aria-pressed',!channels.hidden)
    row.append(literal,expand);root.append(channels)
}
function textures(root,v){
    const images=[...S.files.values()].filter(f=>f.kind!=='dir'&&f.path.startsWith('assets/')&&
        ['png','jpg','jpeg','bmp','tga','tvt'].includes(ext(f.path)))
    for(const [key,label] of Object.entries(maps)){
        const paths={'':tr('未绑定','Unbound')}
        for(const f of images){
            if(key==='opacity_map'&&ext(f.path)==='tvt')continue
            try{paths[relative(v.view.path,f.path)]=f.path.slice(7)}catch{}
        }
        const current=v.props[key]||''
        if(!Object.hasOwn(paths,current))paths[current]=tr('当前 · ','Current · ')+current
        const gain=key==='normal_map'?'normal_scale':key==='occlusion_map'?'occlusion_strength':null
        const row=choose(root,label,key,current,paths,value=>{
            const patch={[key]:value||undefined}
            if(gain&&!value)patch[gain]=undefined
            if(!Object.keys(maps).some(k=>k!=='opacity_map'&&ext(k===key?value:v.props[k]||'')==='tvt'))
                for(const option of mipKeys)patch[option]=undefined
            v.set(patch)
        })
        if((current||v.props.surface_graph?.outputs.height)&&gain==='normal_scale')slider(root,v,gain,tr('法线强度','Normal scale'),0,4,.01,32)
        if((current||v.props.surface_graph?.outputs.occlusion)&&gain==='occlusion_strength')slider(root,v,gain,tr('遮蔽强度','Occlusion'))
        const path=resolve(v.view.path,current),asset=file(path)
        if(asset?.kind==='image'){
            const thumb=el('img')
            thumb.alt=base(path);thumb.title=path;thumb.src=url('media',path,{tile:1})
            row.append(thumb)
        }
    }
    if(Object.keys(maps).some(k=>k!=='opacity_map'&&ext(v.props[k]||'')==='tvt')){
        choose(root,tr('流送优先级','Stream priority'),'mip_feedback',String(v.props.mip_feedback||0),
            {0:tr('投影范围','Projection range'),1:tr('实际采样优先 · TVT2','Prioritize samples · TVT2')},value=>v.set({mip_feedback:value==='1'?1:undefined}))
    }
    if(mipKeys.some(key=>Object.hasOwn(v.props,key))){
        root.append(btn('Eraser',tr('清除流送预算与焦点','Clear streaming budget and focus'),()=>v.set(Object.fromEntries(mipKeys.map(k=>[k,undefined]))),
            tr('清除流送参数','Clear streaming'),'solid',14))
    }
}
export function surfaceFields(root,v){
    const scroll=root.scrollTop
    root.replaceChildren()
    if(instanceMode(v.mode)){
        instanceFields(root,v,{section,color,slider,choose})
        root.scrollTop=scroll
        return
    }
    const graph=v.props.surface_graph
    const launch=btn('GitFork',tr('打开材质节点图','Open material graph'),()=>paintWindow(v,launch),tr('材质节点图','Material graph'),'solid paint-launch',15)
    launch.append(el('i','fill'),span(graph?graph.nodes.length+tr(' 节点 · ',' nodes · ')+graph.size+'²':tr('新建','New'),'small'),icon('ChevronRight',14))
    root.append(launch)
    const main=section(root,v,tr('基础表面','Surface'),'Palette',true)
    color(main,v,'color',tr('基础色','Base color'))
    slider(main,v,'metallic',tr('金属度','Metallic'))
    slider(main,v,'roughness',tr('粗糙度','Roughness'))
    const glass=section(root,v,tr('透射与介质','Transmission and medium'),'Diamond',true)
    slider(glass,v,'transmission',tr('透射率','Transmission'))
    slider(glass,v,'ior',tr('折射率','IOR'),1,4)
    if(v.props.transmission>0||v.props.attenuation_color){
        color(glass,v,'attenuation_color',tr('透光色','Attenuation'))
        slider(glass,v,'attenuation_distance',tr('参考厚度','Thickness'),.000001,4,'any',1e38)
    }
    const detail=section(root,v,tr('表面细节','Surface detail'),'Layers',true)
    choose(detail,tr('纹理','Texture'),'pattern',v.props.pattern||'none',patterns,value=>v.set({pattern:value==='none'?undefined:value}))
    slider(detail,v,'scale',tr('缩放','Scale'),.000001,10,'any',1e4)
    if(v.props.pattern&&v.props.pattern!=='none'){
        color(detail,v,'tint',tr('染色','Tint'))
        slider(detail,v,'amount',tr('强度','Strength'))
    }
    const slots=section(root,v,tr('贴图','Maps'),'Image',true)
    textures(slots,v)
    const cutoff=section(root,v,tr('透明与发光','Transparency and emission'),'Sun',false)
    choose(cutoff,tr('透明模式','Alpha mode'),'alpha',alphaValue(v.props),alpha,value=>v.set({alpha:value}))
    if(alphaValue(v.props)!=='opaque')slider(cutoff,v,'opacity',tr('不透明度','Opacity'))
    if(alphaValue(v.props)==='mask')slider(cutoff,v,'cutoff',tr('裁切阈值','Alpha cutoff'))
    color(cutoff,v,'emission',tr('自发光','Emission'))
    cutoff.append(span(tr('点 RGB 可填写线性颜色。自发光分量可大于 1。','Click RGB to enter linear values. Emission may exceed 1.'),'muted small'))
    root.scrollTop=scroll
}
