import {state as S,el,input,btn,span,guard,textOf,$,base} from './core.js'
import {panel} from './dialogs.js'
import {mutateStack,models} from './motion-data.js'
import {normalizeGraph} from './motion-rules.js'

export function options(list){
    const entries=models(),used=new Set(),duplicate=new Set()
    for(const {path} of entries){
        if(used.has(base(path)))duplicate.add(base(path))
        used.add(base(path))
    }
    list.replaceChildren(new Option('绑定预览模型…',''))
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
    const warning=span('','small layer-warning'),apply=btn('Check','应用图层',save,'应用','solid')
    apply.id='motion-layer-apply'
    let active=tab.motionLayer??-1
    function change(i){
        active=i
        const layer=layers[i]
        const states=(layer?.graph||graph).states.length
        list.replaceChildren()
        for(const [j,name] of ['基础层',...layers.map(t=>t.name||'未命名')].entries()){
            const b=btn(null,'编辑图层 '+name,()=>change(j-1),'','row')
            b.dataset.layer=j-1
            b.setAttribute('aria-pressed',i===j-1)
            b.append(span(j?'0'+j:'◆'),span(name,'truncate'))
            list.append(b)
        }
        const add=btn('Plus','添加动画图层',()=>create(false),'新图层','solid')
        add.id='motion-layer-add'
        add.disabled=layers.length>=8
        list.append(add)
        const tools=el('div','row')
        tools.append(span(layer?'叠加层':'基础层','bright'),span('','fill'),span(states+' 个状态','muted small'))
        fields.replaceChildren(tools)
        if(!layer){
            fields.append(span('基础层驱动完整角色。可以在上面叠加另一张状态图，例如跑步时让手臂独立挥动。','layer-help'),
                span('按列表从上到下混合。所有图层共享数值信号与单帧事件。','muted small'))
            validate()
            return
        }
        const ops=el('div','row layer-ops')
        function move(delta){
            layers.splice(i+delta,0,...layers.splice(i,1))
            change(i+delta)
        }
        const up=btn('ArrowUp','提前混合',()=>move(-1)),down=btn('ArrowDown','推后混合',()=>move(1))
        const clone=btn('Copy','复制图层',()=>create(true))
        up.disabled=i===0;down.disabled=i===layers.length-1;clone.disabled=layers.length>=8
        ops.append(up,down,clone,el('div','fill'),btn('Trash2','移除图层',()=>{
            layers.splice(i,1);change(Math.min(i,layers.length-1))
        },'移除','solid'))
        const row=(name,field,key,write)=>{
            const line=el('label','row')
            field.id='layer-'+key
            field.oninput=()=>{write(field.value);validate()}
            line.append(span(name),field)
            fields.append(line)
        }
        row('名称',input('图层名称',layer.name),'name',v=>{
            layer.name=v;list.querySelector('[aria-pressed=true] .truncate').textContent=v||'未命名'
        })
        const roots=[...new Set([layer.root,...bones])].map(n=>[n||'选择根骨骼…',n])
        row('根骨骼',bones.length?choose('根骨骼',roots,layer.root):input('根骨骼',layer.root),'root',v=>layer.root=v)
        row('混合',choose('混合方式',[['覆盖','replace'],['叠加绑定姿势差值','add']],layer.additive?'add':'replace'),
            'blend',v=>layer.additive=v==='add')
        const numeric=(name,key,step,max)=>row(name,Object.assign(input(name,layer[key],'number'),
            {step,min:0,max,required:true}),key,v=>layer[key]=v===''?NaN:+v)
        numeric('权重','weight',.01,1)
        numeric('羽化层数','feather',1,256)
        row('驱动信号',input('留空时使用固定权重',layer.input),'input',v=>{
            if(v)layer.input=v
            else delete layer.input
        })
        fields.append(span('根骨骼和子节点受影响。羽化让权重沿骨骼层级渐增。数值信号限制在 0 到 1 后乘以权重。','muted small'),ops)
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
                if(missing)warning.textContent='模型中没有唯一的骨骼 '+missing.root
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
        if(tab!==S.tab||source!==textOf(tab))throw Error('源码已更新，关闭面板后再试')
        if(layers.length)graph.layers=layers
        else delete graph.layers
        mutateStack(view,graph,active)
        $('modal').close('save')
    }
    title.append(message,warning,span('','fill'),btn(null,'取消',()=>$('modal').close(''),'取消','solid'),apply)
    rows.append(list,fields,title)
    change(active)
    return panel('动画图层',rows,[],'layer-panel')
}

export function layerPicker(view,foot){
    const select=el('select'),editButton=btn('Layers','管理动画图层',()=>edit(view),'','tiny',15)
    select.setAttribute('aria-label','当前动画图层')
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
        select.replaceChildren(new Option('基础层',-1),...layers.map((l,i)=>new Option(l.name,i)))
        select.value=index
        select.title=index===-1?'完整骨架':layers[index].root
        return layers[index]?.graph||graph
    }
}
