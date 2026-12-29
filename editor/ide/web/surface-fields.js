import {el,span,btn,icon,state as S,file,base,ext,url} from './core.js'
import {resolve,relative} from './structure.js'
import {patterns,alpha,alphaValue,defaults,maps,mipKeys} from './surface-data.js'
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
function slider(root,v,key,name,min=0,max=1,step=.01,limit=max){
    const value=v.props[key]??defaults[key],range=el('input','fill')
    range.type='range';range.min=min;range.max=max;range.step=step;range.value=value
    const field=numeric(key==='scale'?Number.MIN_VALUE:min,limit,value)
    field.setAttribute('aria-label',name+'数值')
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
function color(root,v,key,name){
    const value=v.props[key]??(key==='tint'?v.props.color||defaults.color:defaults[key])
    const palette=el('input'),literal=el('input','mat-hex mono')
    palette.type='color'
    palette.value=literal.value=toHex(value)
    literal.maxLength=7;literal.spellcheck=false
    literal.setAttribute('aria-label',name+' sRGB')
    const row=labeled(root,name,key,palette)
    const channels=el('div','mat-linear row')
    const inputs=value.map((n,i)=>{
        const input=numeric(0,key==='emission'?1e4:1,n)
        const name=key+'.'+'RGB'[i]
        input.setAttribute('aria-label',name)
        input.title='线性 '+name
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
    const expand=btn('SlidersHorizontal','线性 RGB · '+name,()=>{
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
        const paths={'':'未绑定'}
        for(const f of images){
            if(key==='opacity_map'&&ext(f.path)==='tvt')continue
            try{paths[relative(v.view.path,f.path)]=f.path.slice(7)}catch{}
        }
        const current=v.props[key]||''
        if(!Object.hasOwn(paths,current))paths[current]='当前 · '+current
        const gain=key==='normal_map'?'normal_scale':key==='occlusion_map'?'occlusion_strength':null
        const row=choose(root,label,key,current,paths,value=>{
            const patch={[key]:value||undefined}
            if(gain&&!value)patch[gain]=undefined
            v.set(patch)
        })
        if(current&&gain==='normal_scale')slider(root,v,gain,'法线强度',0,4,.01,32)
        if(current&&gain==='occlusion_strength')slider(root,v,gain,'遮蔽强度')
        const path=resolve(v.view.path,current),asset=file(path)
        if(asset?.kind==='image'){
            const thumb=el('img')
            thumb.alt=base(path);thumb.title=path;thumb.src=url('media',path)
            row.append(thumb)
        }
    }
    if(mipKeys.some(key=>Object.hasOwn(v.props,key))){
        root.append(btn('Eraser','清除流送预算与焦点',()=>v.set(Object.fromEntries(mipKeys.map(k=>[k,undefined]))),
            '清除流送参数','solid',14))
    }
}
export function surfaceFields(root,v){
    const scroll=root.scrollTop
    root.replaceChildren()
    const main=section(root,v,'基础表面','Palette',true)
    color(main,v,'color','基础色')
    slider(main,v,'metallic','金属度')
    slider(main,v,'roughness','粗糙度')
    const glass=section(root,v,'透射与介质','Diamond',true)
    slider(glass,v,'transmission','透射率')
    slider(glass,v,'ior','折射率',1,4)
    if(v.props.transmission>0||v.props.attenuation_color){
        color(glass,v,'attenuation_color','透光色')
        slider(glass,v,'attenuation_distance','参考厚度',.000001,4,'any',1e38)
    }
    const detail=section(root,v,'表面细节','Layers',true)
    choose(detail,'纹理','pattern',v.props.pattern||'none',patterns,value=>v.set({pattern:value==='none'?undefined:value}))
    slider(detail,v,'scale','缩放',.000001,10,'any',1e4)
    if(v.props.pattern&&v.props.pattern!=='none'){
        color(detail,v,'tint','染色')
        slider(detail,v,'amount','强度')
    }
    const slots=section(root,v,'贴图','Image',true)
    textures(slots,v)
    const cutoff=section(root,v,'透明与发光','Sun',false)
    choose(cutoff,'透明模式','alpha',alphaValue(v.props),alpha,value=>v.set({alpha:value}))
    if(alphaValue(v.props)!=='opaque')slider(cutoff,v,'opacity','不透明度')
    if(alphaValue(v.props)==='mask')slider(cutoff,v,'cutoff','裁切阈值')
    color(cutoff,v,'emission','自发光')
    cutoff.append(span('点 RGB 可填写线性颜色。自发光分量可大于 1。','muted small'))
    root.scrollTop=scroll
}
