import {tr,el,span,input,toast} from './core.js'
import {panel} from './dialogs.js'
import {options} from './rig-input.js'
import {rounded,kinds,reach} from './rig-data.js'

import {names,skeleton,prune} from './rig-paths.js'
export {names} from './rig-paths.js'

/** Walk each ancestry once. Avoid testing every joint against every possible chain. */
function routes(nodes,type){
    const map=new Map(),allowed=new Set(names(nodes))
    for(const node of nodes){
        if(!allowed.has(node.name))continue
        let bone=node
        for(let depth=1;depth<32;depth++){
            bone=nodes[bone.parent]
            if(!bone||bone.fixed)break
            if(type==='ik'&&depth!==2||!allowed.has(bone.name))continue
            if(!map.has(bone.name))map.set(bone.name,[])
            map.get(bone.name).push(node.name)
        }
    }
    return map
}
export const tips=(nodes,bone,type)=>routes(nodes,type).get(bone)||[]

function nextName(v,kind){
    const prefix={ik:'Reach',chain:'Chain',pin:'Pin',look:'Look',turn:'Turn',shape:'Face'}[kind]
    const taken=new Set(v.data.controls.map(c=>c.name))
    for(let i=1;i<=129;i++)if(!taken.has(prefix+i))return prefix+i
}

export async function addControl(v){
    if(!v.pose)return toast(tr('等待模型载入','Waiting for model'))
    v.pause()
    const {nodes,shapes}=v.pose
    const graph=skeleton(nodes),source=v.source
    const box=el('div','stack rig-add')
    const all=names(nodes),labels=[...new Set(shapes.map(s=>s.name).filter(Boolean))]
    const kind=options(Object.entries(kinds),'ik')
    const bone=options(all,nodes[v.bone]?.name),tip=el('select')
    const label=input(tr('控制名称','Control name'),'')
    const shape=options(labels,labels[0])
    const add=(name,node)=>{
        const row=el('label','row');row.append(span(name,'fill'),node)
        node.setAttribute('aria-label',name);box.append(row)
        return row
    }
    add(tr('类型','Type'),kind);add(tr('名称','Name'),label)
    const joint=add(tr('起始骨骼','Start bone'),bone),end=add(tr('末端骨骼','End bone'),tip),face=add(tr('表情通道','Expression channel'),shape)
    const root=el('select')
    const common=add(tr('求解根','Solver root'),root)
    const hint=el('p','muted small')
    box.append(hint)
    function fill(){
        const candidates=reach(kind.value)?tips(nodes,bone.value,kind.value):[]
        tip.replaceChildren(...candidates.map(x=>new Option(x,x)))
        common.hidden=kind.value!=='pin'
        if(!common.hidden){
            const roots=graph.ancestors(bone.value)
            root.replaceChildren(...roots.map(x=>new Option(x,x)))
            root.value=v.data.body?.root??(roots.includes('Hips')?'Hips':roots.at(-1))
            root.disabled=!!v.data.body
        }
        hint.textContent=kind.value==='pin'?(bone.value?tr('与其他目标联合求解。初始位置取自当前姿势。',
            'Solves with other targets. Starts at the current pose.'):tr('当前求解根下没有可添加的目标，最多 8 个。','No targets available below this root. Up to 8 targets.')):
            kind.value==='ik'?tr('选择由两段相连骨骼组成的链，例如大臂到手。','Choose two connected bones, such as an upper arm through the hand.'):
            kind.value==='chain'?tr('选择同一父子路径上的关节，最多 31 段。','Choose joints on one parent path with up to 31 segments.'):
            kind.value==='look'?tr('以骨骼局部 +Z 轴为朝向，目标点使用模型坐标。','Aims the local +Z axis at a target in model space.'):
            kind.value==='turn'?tr('沿骨骼局部轴旋转，角度单位为度。','Rotate along local bone axes in degrees.'):tr('用已有的表情通道驱动变形。','Drive deformation with a morph channel.')
    }
    function setup(){
        const type=kind.value
        face.hidden=type!=='shape';joint.hidden=!face.hidden;end.hidden=!reach(type)
        const data=type==='pin'?graph.choices(v.data):reach(type)?[...routes(nodes,type).keys()]:all
        const choice=nodes[v.bone]?.name
        bone.replaceChildren(...data.map(x=>new Option(x,x)))
        if(data.includes(choice))bone.value=choice
        else if(type==='pin'&&data.includes('HandL'))bone.value='HandL'
        else if(type==='ik'&&data.includes('ArmL'))bone.value='ArmL'
        label.value=nextName(v,type)
        fill()
    }
    kind.onchange=setup;bone.onchange=fill
    setup()
    if(await panel(tr('添加骨骼控制','Add rig control'),box,[['cancel',tr('取消','Cancel')],['yes',tr('添加','Add'),'primary','Plus']])!=='yes')return
    if(!v.current())return
    if(v.source!==source)throw Error(tr('控制文件已更改，请重新选择骨骼','Rig changed. Select the bones again.'))
    const next=structuredClone(v.data)
    const c={name:label.value.trim(),type:kind.value,weight:1}
    if(v.data.controls.some(x=>x.name===c.name)||!c.name)throw Error(tr('请使用未占用的控制名称','Choose an unused control name'))
    if(c.type==='shape'){
        if(!shape.value)throw Error(tr('模型没有可用的表情通道','No expression channels available'))
        c.shape=shape.value;c.value=.5
    }else{
        if(!bone.value)throw Error(tr('找不到可用的骨骼','No usable bones found'))
        c.bone=bone.value
        const p=nodes.find(n=>n.name===c.bone).position
        c.target=c.type==='look'?[p[0],p[1],p[2]+1]:[0,0,0]
        if(c.type==='pin'){
            if(!root.value)throw Error(tr('需要一个可用的求解根','Select a valid solver root'))
            c.target=p.map(rounded)
            if(/foot|ankle|脚|足/i.test(c.bone))c.lock=graph.terminal(c.bone,next.controls.filter(n=>n.type==='pin'))
            next.body??={root:root.value,iterations:24,travel:0,pull:.2,tolerance:.0005}
        }
        if(reach(c.type)){
            const node=nodes.find(n=>n.name===tip.value)
            if(!node)throw Error(tr('请选择末端骨骼','Choose an end bone'))
            c.tip=tip.value
            c.target=node.position.map(rounded)
            c.pole=nodes[node.parent].position.map(rounded)
        }
    }
    next.controls.push(c)
    if(c.type==='pin')prune(next,nodes)
    v.update(next,next.controls.length-1)
}
