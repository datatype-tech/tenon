import {tr,state as S,el,input,btn,span,guard,textOf,$,base} from './core.js'
import {panel} from './dialogs.js'
import {mutateStack,models} from './motion-data.js'
import {normalizeGraph} from './motion-rules.js'

export function options(list){
    const entries=models(),used=new Set(),duplicate=new Set()
    for(const {path} of entries){
        if(used.has(base(path)))duplicate.add(base(path))
        used.add(base(path))
    }
    list.replaceChildren(new Option(tr('绑定预览模型…','Bind preview model…'),''))
    for(const {path} of entries)list.add(new Option(duplicate.has(base(path))?path:base(path),path))
}

function choose(title,items,initial){
    const elmt=el('select')
    elmt.setAttribute('aria-label',title)
    for(const [name,value] of items)elmt.add(new Option(name,value))
    elmt.value=initial
    return elmt
}

function edit(view){
    const {tab,source,mesh}=view
    const graph=structuredClone(view.graph),layers=graph.layers||[]
    const names=mesh?.bones||[],bones=names.filter(n=>n&&names.indexOf(n)===names.lastIndexOf(n))
    const rows=el('div','layer-board'),list=el('section','layer-list stack'),fields=el('section','layer-fields stack')
    const message=span('','small'),title=el('div','row')
    const warning=span('','small layer-warning'),apply=btn('Check',tr('应用图层','Apply layer'),save,tr('应用','Apply'),'solid')
    apply.id='motion-layer-apply'
    let active=tab.motionLayer??-1
    function change(i){
        active=i
        const layer=layers[i]
        const states=(layer?.graph||graph).states.length
        list.replaceChildren()
        for(const [j,name] of [tr('基础层','Base'),...layers.map(t=>t.name||tr('未命名','Untitled'))].entries()){
            const b=btn(null,tr('编辑图层 ','Edit layer ')+name,()=>change(j-1),'','row')
            b.dataset.layer=j-1
            b.setAttribute('aria-pressed',i===j-1)
            b.append(span(j?'0'+j:'◆'),span(name,'truncate'))
            list.append(b)
        }
        const add=btn('Plus',tr('添加动画图层','Add animation layer'),()=>create(false),tr('新图层','New layer'),'solid')
        add.id='motion-layer-add'
        add.disabled=layers.length>=8
        list.append(add)
        const tools=el('div','row')
        tools.append(span(layer?tr('叠加层','Overlay'):tr('基础层','Base'),'bright'),span('','fill'),span(states+tr(' 个状态',' states'),'muted small'))
        fields.replaceChildren(tools)
        if(!layer){
            fields.append(span(tr('基础层驱动完整角色。可以在上面叠加另一张状态图，例如跑步时让手臂独立挥动。','The base layer animates the character. Add a graph to control selected bones, such as an arm waving during a run.'),'layer-help'),
                span(tr('按列表从上到下混合。所有图层共享数值信号与单帧事件。','Layers blend from top to bottom and share signals and one-frame events.'),'muted small'))
            validate()
            return
        }
        const ops=el('div','row layer-ops')
        function move(delta){
            layers.splice(i+delta,0,...layers.splice(i,1))
            change(i+delta)
        }
        const up=btn('ArrowUp',tr('提前混合','Blend earlier'),()=>move(-1)),down=btn('ArrowDown',tr('推后混合','Blend later'),()=>move(1))
        const clone=btn('Copy',tr('复制图层','Duplicate layer'),()=>create(true))
        up.disabled=i===0;down.disabled=i===layers.length-1;clone.disabled=layers.length>=8
        ops.append(up,down,clone,el('div','fill'),btn('Trash2',tr('移除图层','Remove layer'),()=>{
            layers.splice(i,1);change(Math.min(i,layers.length-1))
        },tr('移除','Remove'),'solid'))
        const row=(name,field,key,write)=>{
            const line=el('label','row')
            field.id='layer-'+key
            field.oninput=()=>{write(field.value);validate()}
            line.append(span(name),field)
            fields.append(line)
        }
        row(tr('名称','Name'),input(tr('图层名称','Layer name'),layer.name),'name',v=>{
            layer.name=v;list.querySelector('[aria-pressed=true] .truncate').textContent=v||tr('未命名','Untitled')
        })
        const roots=[...new Set([layer.root,...bones])].map(n=>[n||tr('选择根骨骼…','Choose root bone…'),n])
        row(tr('根骨骼','Root bone'),bones.length?choose(tr('根骨骼','Root bone'),roots,layer.root):input(tr('根骨骼','Root bone'),layer.root),'root',v=>layer.root=v)
        row(tr('混合','Blend'),choose(tr('混合方式','Blend mode'),[[tr('覆盖','Override'),'replace'],[tr('叠加绑定姿势差值','Additive from bind pose'),'add']],layer.additive?'add':'replace'),
            'blend',v=>layer.additive=v==='add')
        const numeric=(name,key,step,max)=>row(name,Object.assign(input(name,layer[key],'number'),
            {step,min:0,max,required:true}),key,v=>layer[key]=v===''?NaN:+v)
        numeric(tr('权重','Weight'),'weight',.01,1)
        numeric(tr('羽化层数','Feather levels'),'feather',1,256)
        row(tr('驱动信号','Driver signal'),input(tr('留空时使用固定权重','Leave blank for fixed weight'),layer.input),'input',v=>{
            if(v)layer.input=v
            else delete layer.input
        })
        fields.append(span(tr('根骨骼和子节点受影响。羽化让权重沿骨骼层级渐增。数值信号限制在 0 到 1 后乘以权重。',
            'Affects the root and its descendants. Feathering increases weight down the hierarchy. Signals are clamped to 0–1 before weighting.'),'muted small'),ops)
        validate()
        list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
    }
    function validate(){
        message.textContent=layers.length+' / 8'
        try{
            normalizeGraph({...graph,layers})
            warning.textContent='';apply.disabled=false
            if(bones.length){
                const missing=layers.find(x=>!bones.includes(x.root))
                if(missing)warning.textContent=tr('模型中没有唯一的骨骼 ','Missing or ambiguous model bone ')+missing.root
            }
        }catch(e){warning.textContent=e.message;apply.disabled=true}
    }
    function create(copy){
        const clip=mesh?.clips[0]?.name||graph.states[0].clip
        const layer=copy?structuredClone(layers[active]):{
            root:bones.find(n=>/spine|chest/i.test(n))||bones[0]||'',weight:1,feather:0,additive:false,
            graph:{version:1,entry:'Start',states:[{name:'Start',clip,x:80,y:92}],transitions:[]}
        }
        let i=layers.length+1
        do{layer.name='Layer '+i++}while(layers.some(t=>t.name===layer.name))
        layers.push(layer);change(layers.length-1)
        fields.querySelector('input')?.select()
    }
    function save(){
        if(tab!==S.tab||source!==textOf(tab))throw Error(tr('源码已更新，关闭面板后再试','Source changed. Close the panel and try again.'))
        if(layers.length)graph.layers=layers
        else delete graph.layers
        mutateStack(view,graph,active)
        $('modal').close('save')
    }
    title.append(message,warning,span('','fill'),btn(null,tr('取消','Cancel'),()=>$('modal').close(''),tr('取消','Cancel'),'solid'),apply)
    rows.append(list,fields,title)
    change(active)
    return panel(tr('动画图层','Animation layers'),rows,[],'layer-panel')
}

export function layerPicker(view,foot){
    const select=el('select'),editButton=btn('Layers',tr('管理动画图层','Manage animation layers'),()=>edit(view),'','tiny',15)
    select.setAttribute('aria-label',tr('当前动画图层','Active layer'))
    select.id='motion-layer';editButton.id='motion-layers'
    select.onchange=guard(()=>{
        view.tab.motionLayer=+select.value
        delete view.tab.motionPick
        view.refresh(true);view.fit()
    })
    foot.prepend(select,editButton)
    return graph=>{
        const layers=graph.layers||[]
        const chosen=view.tab.motionLayer??-1
        const index=layers[chosen]?chosen:-1
        view.tab.motionLayer=index
        select.replaceChildren(new Option(tr('基础层','Base'),-1),...layers.map((l,i)=>new Option(l.name,i)))
        select.value=index
        select.title=index===-1?tr('完整骨架','Full skeleton'):layers[index].root
        return layers[index]?.graph||graph
    }
}
