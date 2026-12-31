import {tr,btn,el,input,span} from './core.js'
import {rules} from './land-filter.js'

const labels={a:tr('输入 A','Input A'),b:tr('输入 B','Input B'),name:tr('散布材质层','Scatter surface'),scale:tr('波长 (m)','Wavelength (m)'),seed:tr('噪声种子','Noise seed'),
    low:tr('下限','Lower limit'),high:tr('上限','Ceiling'),fade:tr('边缘渐变','Falloff'),value:tr('权重','Weight')}
const notes={
    material:tr('读取此材质的遮罩和不透明度。隐藏时权重为零。','Use this layer’s mask and opacity. Hidden layers have zero weight.'),paint:tr('读取基础涂色遮罩。','Use the base paint mask.'),
    trail:tr('读取道路的覆盖比例。原有的清除带仍然有效。','Use path coverage. Existing clearance zones remain active.'),noise:tr('增加波长可以将零散的分布连成片。','Longer wavelengths create larger clusters.'),
    slope:tr('按地表坡度筛选，单位为度。','Filter by surface slope in degrees.'),height:tr('按道路修整后的地表高度筛选，单位为米。','Filter by terrain height in meters after path grading.'),
    constant:tr('常量范围 0 至 1。','Constant between 0 and 1.'),remap:tr('将指定区间映射至 0 至 1，区间外取端点值。','Map this range to 0–1 and clamp values outside it.'),
    multiply:tr('两路权重相乘。','Multiply both weights.'),min:tr('保留较低的权重。','Keep the lower weight.'),max:tr('保留较高的权重。','Keep the higher weight.'),
    inverse:tr('将权重反转，0 变为 1。','Invert the weight, mapping 0 to 1.'),subtract:tr('输入 A 减去 B，最低为 0。','Subtract B from A, down to zero.')
}

export function dropdown(label,items,value,onChange){
    const sel=el('select')
    sel.setAttribute('aria-label',label)
    for(const [id,text,disabled] of items){
        const opt=new Option(text,id)
        opt.disabled=!!disabled
        sel.add(opt)
    }
    sel.value=value
    sel.onchange=()=>onChange(sel.value)
    return sel
}

/** Defaults for an unconnected input, or a new operator downstream of the selected node. */
export function newRule(op,id,v,graph,selected){
    const a=selected||'',b=graph.nodes.find(x=>x.id!==selected)?.id??a
    const {low,high,span}=v.gridData
    const opts={
        height:{low,high,fade:0},slope:{low:0,high:36,fade:8},
        noise:{scale:+(span/6).toFixed(2),seed:187},constant:{value:1},
        material:{name:v.data.surface?.layers?.[0]?.name??''},
        inverse:{a},remap:{a,low:.28,high:.72}
    }
    return {id,op,...(opts[op]??(rules[op].includes('b')?{a,b}:{}))}
}

function field(host,label,control){
    const line=el('label')
    line.append(span(label),control)
    host.append(line)
}

/** Node editing stays local until the user applies the entire graph. */
export function inspect(box,graph,n,v,update,refresh,remove){
    box.replaceChildren()
    if(!n){
        box.append(span(tr('未选择节点','No node selected'),'muted'))
        return
    }
    const name=input(tr('节点名称','Node name'),n.id)
    field(box,tr('节点名称','Node name'),name)
    name.maxLength=40
    name.oninput=()=>{
        const valid=/^[A-Za-z_]\w{0,39}$/.test(name.value)&&!graph.nodes.some(x=>x!==n&&x.id===name.value)
        name.setCustomValidity(valid?'':tr('使用唯一英文标识符','Use a unique ASCII identifier'))
        if(valid){
            for(const x of graph.nodes)for(const k of ['a','b'])if(x[k]===n.id)x[k]=name.value
            if(graph.output===n.id)graph.output=name.value
            n.id=name.value
        }
        update(n.id)
    }
    const ids=graph.nodes.filter(x=>x!==n).map(x=>[x.id,x.id+' · '+rules[x.op][0]])
    const layers=(v.data.surface?.layers??[]).map(x=>[x.name,x.name])
    const kinds=Object.entries(rules).map(([k,[text]])=>[k,text,k==='material'&&!layers.length])
    field(box,tr('操作','Operation'),dropdown(tr('节点操作','Operation'),kinds,n.op,op=>{
        if(op===n.op)return
        const list=graph.nodes.filter(x=>x!==n)
        graph.nodes[graph.nodes.indexOf(n)]=newRule(op,n.id,v,{nodes:list},list[0]?.id)
        refresh(n.id)
    }))
    box.append(span(notes[n.op],'rule-hint'))
    for(const k of rules[n.op].slice(1)){
        const key=labels[k]
        if(['a','b','name'].includes(k)){
            const items=k==='name'?layers:ids
            field(box,key,dropdown(key,[['',tr('请选择','Choose')],...items],n[k]??'',value=>{
                n[k]=value
                update(n.id)
            }))
            continue
        }
        const control=input(key,n[k]??0,'number')
        control.step=k==='seed'?'1':'any'
        control.oninput=()=>{n[k]=control.valueAsNumber;update(n.id)}
        field(box,key,control)
    }
    const output=btn('Check',tr('设为输出','Set as output'),()=>{graph.output=n.id;refresh(n.id)},tr('设为输出','Set as output'),'solid')
    output.disabled=n.id===graph.output
    const del=btn('Trash2',tr('删除节点','Delete node'),remove,'','solid danger')
    del.disabled=graph.nodes.some(x=>x.a===n.id||x.b===n.id)
    if(del.disabled)del.title=tr('请先断开其他节点的输入','Disconnect inputs on dependent nodes first')
    const actions=el('div','row rule-actions')
    actions.append(output,del)
    box.append(actions)
}
