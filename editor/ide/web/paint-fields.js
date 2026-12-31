import {tr,el,span,btn,input,icon} from './core.js'
import {fromHex,toHex} from './surface-library.js'
import {groups,labels,sources,pins,patterns,targets,sizes} from './paint-schema.js'
import {outputId,rename,remove} from './paint-model.js'

export function choices(props,select){
    const list=el('select','paint-add')
    list.setAttribute('aria-label',tr('添加材质节点','Add material node'))
    list.append(new Option(tr('＋ 添加节点','＋ Add'),''))
    for(const [title,...ops] of groups){
        const group=el('optgroup');group.label=title
        for(const op of ops){
            const path=props[sources[op]],option=new Option(labels[op],op)
            option.disabled=!!sources[op]&&(!path||path.toLowerCase().endsWith('.tvt'))
            group.append(option)
        }
        list.append(group)
    }
    list.onchange=()=>{
        const op=list.value
        list.value=''
        if(op)select(op)
    }
    return list
}

function row(host,text,field,key){
    field.dataset.key=key
    field.setAttribute('aria-label',text)
    const line=el('div','paint-row row')
    line.append(span(text),field)
    host.append(line)
    return line
}
function number(value,action,min=-1024,max=1024,step='any'){
    const field=input('',value,'number')
    field.min=min;field.max=max;field.step=step;field.className='mono fill'
    field.onchange=()=>action(field.valueAsNumber)
    field.onkeydown=e=>{if(e.key==='Enter')field.blur()}
    return field
}

function argument(host,n,v){
    if(!Object.hasOwn(n,'value'))return
    const write=value=>v.update(n.id,{value})
    if(Array.isArray(n.value)){
        if(n.op==='color'){
            const field=input('',toHex(n.value),'color')
            field.onchange=()=>write(fromHex(field.value))
            row(host,'sRGB',field,'rgb')
        }
        const channels=el('div','row fill')
        for(let i=0;i<3;i++){
            const field=number(n.value[i],value=>{
                const next=n.value.slice()
                next[i]=value
                write(next)
            })
            field.setAttribute('aria-label',(n.op==='color'?'RGB':'XYZ')[i])
            channels.append(field)
        }
        row(host,n.op==='color'?tr('线性 RGB','Linear RGB'):tr('偏移量','Offset'),channels,'value')
        return
    }
    const freq=patterns.includes(n.op),power=n.op==='power'
    const field=number(n.value,write,freq?1:power?.01:-1024,freq?256:power?32:1024,freq?1:'any')
    const title=freq?tr('周期数','Cycles'):power?tr('指数','Exponent'):n.op==='rotate'?tr('旋转角度','Rotation'):n.op==='tile'?tr('重复次数','Repeats'):tr('数值','Value')
    row(host,title,field,'value')
    const range=input('',n.value,'range')
    range.min=freq?1:power?.01:n.op==='rotate'?-180:n.op==='tile'?0:Math.min(0,n.value)
    range.max=freq?256:power?32:n.op==='rotate'?180:n.op==='tile'?16:Math.max(1,n.value)
    range.step=freq||n.op==='rotate'?1:.01
    range.value=n.value
    range.setAttribute('aria-label',tr('拖动调整','Drag to adjust')+title)
    range.oninput=()=>{field.value=range.value;v.previewValue(n.id,range.valueAsNumber)}
    range.onchange=()=>write(range.valueAsNumber)
    range.onpointercancel=()=>{range.value=field.value=n.value;v.previewValue(n.id,n.value)}
    host.append(range)
}

export function inspector(host,v){
    const {nodes,outputs}=v.graph
    const n=v.info.table.get(v.selected),title=el('div','paint-inspect-title row')
    title.append(icon(n?'SlidersHorizontal':'SwatchBook',15),span(n?labels[n.op]:tr('材质输出','Material output'),'fill'))
    host.replaceChildren(title)
    if(n){
        title.append(btn('CopyPlus',tr('复制节点','Duplicate node'),()=>v.add(n.op,true),'','square',15),
            btn('Trash2',tr('删除节点','Delete node'),()=>v.edit(g=>remove(g,n.id)),'','square',15))
        const name=input(tr('标识','ID'),n.id)
        name.className='mono fill';name.maxLength=64
        name.onchange=()=>v.edit(g=>rename(g,n.id,name.value.trim()))
        name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)name.blur()}
        row(host,tr('标识','ID'),name,'id')
        argument(host,n,v)
    }else{
        const size=el('select','fill')
        for(const n of sizes)size.append(new Option(n+' × '+n,n))
        size.value=v.graph.size
        size.onchange=()=>v.edit(g=>{g.size=+size.value;return outputId})
        row(host,tr('输出尺寸','Output size'),size,'size')
    }
    for(const [key,name] of Object.entries(n?pins(n.op):targets)){
        const list=el('select','mono fill')
        if(!n)list.append(new Option(tr('未连接','Unconnected'),''))
        for(const other of nodes){
            if(other===n)continue
            list.append(new Option(other.id+' · '+labels[other.op],other.id))
        }
        list.value=(n||outputs)[key]||''
        list.onchange=()=>v.connect(v.selected,key,list.value)
        const line=row(host,name,list,key)
        const jump=btn('Crosshair',tr('定位','Locate')+name+tr('输入','Input'),()=>v.select(list.value,true),'','square',14)
        jump.disabled=!list.value;line.append(jump)
    }
    let text=tr('颜色和自发光使用线性 RGB，标量输出读取红通道。新接线会将对应的表面系数设为 1。','Color and emission use linear RGB. Scalar outputs read red. New links set the matching surface factor to 1.')
    if(n){
        text=({mix:tr('权重为 0 取底色，为 1 取叠色。权重使用红通道。','A weight of 0 selects the base and 1 selects the overlay. Weight reads red.'),uv:tr('R、G 分别对应 U、V。纹理坐标按 0 到 1 循环。','R maps to U and G to V. UVs wrap from 0 to 1.'),
            power:tr('先把输入限定在 0 到 1，再对每个通道求幂。','Clamp the input to 0–1, then apply the exponent to each channel.'),compose:tr('取每个输入的红通道，依次组成 RGB。','Combine the red channels of three inputs into RGB.')
        })[n.op]||tr('从右侧输出端拖线至下一个输入端。也可以依次点击两个端口。','Drag from a right output to the next input, or click both ports in order.')
        if(sources[n.op])text=tr('读取 ','Read ')+v.base[sources[n.op]]+tr('。切换到节点预览查看实际采样结果。','. Use Node preview to see the sample.')
        if(!v.info.used.has(n.id))text=tr('此节点未接入材质输出，不影响画面。','This node has no effect until it connects to a material output.')
    }
    host.append(span(text,'paint-note muted'))
}
