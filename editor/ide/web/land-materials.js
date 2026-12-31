import {tr,el,span,btn} from './core.js'
import {field,toggle,weight} from './rig-input.js'
import {palette} from './land-data.js'
import {rgb} from './land-surface.js'

const samples=[
    [tr('红陶','Terracotta'),[.55,.16,.065],.8,0],[tr('湿岩','Wet rock'),[.08,.115,.13],.14,0],[tr('黄铜','Brass'),[.71,.43,.12],.32,.85]
]

/** Choose the base brush or a named material without changing the stored terrain. */
export function materialPicker(v){
    const list=el('select','land-picker')
    list.setAttribute('aria-label',tr('笔刷材质','Brush material'))
    list.add(new Option(tr('基础涂色','Base color'),''))
    for(const layer of v.data.surface?.layers??[]){
        list.add(new Option(layer.name+(layer.visible?'':tr(' · 已隐藏',' · Hidden')),layer.name))
    }
    list.value=v.brush.layer||''
    list.onchange=()=>v.material(list.value)
    return list
}

/** Controls operate on a draft owned by the document undo history. Reordering carries the mask. */
export function materialFields(v,box,swatch){
    const layers=v.data.surface?.layers??[]
    const names=layers.map(layer=>layer.name)
    const index=names.indexOf(v.brush.layer)
    const item=layers[index]
    const add=btn('Plus',tr('添加地表材质层','Add surface layer'),()=>{
        const [label,color,roughness,metallic]=samples[layers.length]
        let name=label,n=2
        while(names.includes(name))name=label+' '+n++
        v.change(d=>{
            d.surface??=structuredClone(palette)
            d.surface.layers??=[]
            d.surface.layers.push({name,color,roughness,metallic,visible:true,opacity:1})
        })
        v.material(name)
    },tr('添加材质层','Add layer'),'solid',14)
    add.disabled=layers.length>=3
    const acts=el('div','row land-actions')
    acts.append(span(layers.length+' / 3','fill muted small'),add)
    box.append(acts)
    if(!layers.length)return
    const rack=el('div','land-coats')
    for(let i=layers.length-1;i>=0;i--){
        const layer=layers[i]
        const button=btn('',tr('绘制 ','Paint ')+layer.name,()=>v.material(layer.name),'','row land-coat')
        const mark=span('','land-chip')
        mark.style.backgroundColor=rgb(layer.color)
        button.setAttribute('aria-pressed',String(i===index))
        button.dataset.coat=i
        button.append(mark,span(layer.name,'fill truncate'),span(layer.visible?
            (layer.mask?Math.round(layer.opacity*100)+'%':tr('未绘制','No render')):tr('已隐藏','Hidden'),'muted small'))
        rack.append(button)
    }
    box.append(rack)
    if(!item)return
    const edit=fn=>v.change(d=>fn(d.surface.layers[index]))
    field(box,tr('材质层名称','Layer name'),item.name,name=>{
        v.change(d=>{
            d.surface.layers[index].name=name
            for(const layer of d.scatter)for(const n of layer.filter?.nodes??[])
                if(n.op==='material'&&n.name===item.name)n.name=name
        })
        v.material(name)
    })
    swatch(box,tr('材质层颜色','Layer color'),item.color,value=>edit(a=>{a.color=value}))
    weight(box,tr('材质层粗糙度','Layer roughness'),item.roughness,n=>edit(a=>{a.roughness=n}))
    weight(box,tr('材质层金属度','Layer metallic'),item.metallic,n=>edit(a=>{a.metallic=n}))
    weight(box,tr('材质层不透明度','Layer opacity'),item.opacity,n=>edit(a=>{a.opacity=n}))
    toggle(box,tr('显示材质层','Show layer'),item.visible,visible=>edit(a=>{a.visible=visible}))
    const action=el('div','land-actions row')
    for(const [title,icon,offset] of [[tr('上移材质层','Move layer up'),'ArrowUp',1],[tr('下移材质层','Move layer down'),'ArrowDown',-1]]){
        const target=index+offset
        const move=btn(icon,title,()=>v.change(d=>{
            const list=d.surface.layers
            list.splice(target,0,...list.splice(index,1))
        }))
        move.disabled=!layers[target]
        action.append(move)
    }
    const clear=btn('Eraser',tr('清除材质遮罩','Clear material mask'),()=>edit(a=>{delete a.mask}))
    clear.disabled=!item.mask
    const used=v.data.scatter.find(row=>row.filter?.nodes.some(n=>n.op==='material'&&n.name===item.name))
    const remove=btn('Trash2',tr('删除材质层','Delete layer'),()=>v.change(d=>{
        d.surface.layers.splice(index,1)
        if(!d.surface.layers.length)delete d.surface.layers
    }))
    if(used){
        remove.disabled=true
        remove.title=tr('请先解除 ','First unlink ')+used.name+tr(' 的散布规则引用',' from scatter rules')
    }
    action.append(clear,span('','fill'),remove)
    box.append(action)
}
