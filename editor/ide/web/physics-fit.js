import {tr,act,state as S,api,el,btn,span,file,input,clamp,toast} from './core.js'
import {names} from './rig-create.js'
import {options,choice} from './rig-input.js'
import {modelPath,resolve,rounded} from './rig-data.js'
import {relative} from './structure.js'
import {panel} from './dialogs.js'
import {unique} from './physics-presets.js'
import {add,sub,unit} from './physics-space.js'

export function modelFields(v,box){
    const models=[...S.files.values()].filter(f=>f.kind!=='dir'&&f.path.startsWith('assets/')&&modelPath(f.path))
        .map(f=>relative(v.tab.path,f.path))
    const name=v.data.model
    if(name&&!models.includes(name))models.push(name)
    choice(box,tr('骨骼模型','Skeletal model'),[['',tr('无','None')],...models],name||'',value=>v.change((_,doc)=>{
        if(value)doc.model=value
        else delete doc.model
    }))
    if(!name)return
    const line=el('div','row')
    line.append(btn('Route',tr('读取骨架','Read skeleton'),()=>skeleton(v,true),tr('读取骨架','Read skeleton'),'solid'),
        btn('Boxes',tr('沿骨骼生成','Generate from bones'),()=>fit(v),tr('沿骨骼生成','Generate from bones'),'solid'))
    box.append(line)
}

export async function skeleton(v,force=false){
    if(!v.data?.model)throw Error(tr('请在模拟设置选择骨骼模型','Choose a skeletal model in Simulation'))
    v.pause()
    const src=v.source,path=resolve(v.tab,v.data.model)
    const stamp=file(path)?.stamp
    if(stamp===undefined)throw Error(tr('模型不存在 · ','Missing model · ')+path)
    if(!force&&v.skeleton?.path===path&&stamp===v.skeleton.stamp)return v.skeleton
    const motion=JSON.stringify({rig:{version:1,controls:[]}})
    const result=await api('model',{path,width:320,shape:'square',motion})
    if(!v.current()||v.source!==src)throw Error(tr('物理资产已更改','Physics asset changed'))
    const nodes=result.motion.nodes
    const allowed=names(nodes)
    if(!allowed.length)throw Error(tr('模型没有可绑定的命名骨骼','No named bones to bind'))
    v.skeleton={nodes,allowed,path,stamp,clips:result.model.mesh.clips}
    v.draw();act.inspect()
    if(force)toast(tr('已读取 ','Loaded ')+allowed.length+tr(' 个可绑定节点',' bindable nodes'))
    return v.skeleton
}

/** Orient the local +Y axis along the segment, then reserve a small gap for the joint. */
export function capsule(a,b,width){
    const delta=sub(b,a),length=Math.hypot(...delta)
    if(length<.005||length>99)throw Error(tr('骨段长度应在 0.005 至 99 米之间','Bone length must be between 0.005 and 99 meters'))
    const axis=unit(delta)
    const radius=rounded(clamp(width*length,.001,Math.min(50,(length-.001)*.48)))
    const segment=rounded(Math.max(.001,length*.95-2*radius))
    const rotation=[Math.asin(clamp(axis[2],-1,1)),0,Math.atan2(-axis[0],axis[1])]
    const mass=clamp(Math.PI*radius**2*(segment+4*radius/3)*985,.001,1e5)
    return {shape:'capsule',position:add(a,delta,.5).map(rounded),radius,length:segment,
        rotation:rotation.map(x=>rounded(x*180/Math.PI)),mass:rounded(mass)}
}

function generate(doc,nodes,indices,width){
    const byName=new Map(doc.bodies.filter(b=>b.bone).map(b=>[b.bone,b.id]))
    const made=[]
    for(const [i,end] of indices){
        const {name,position}=nodes[i]
        if(byName.has(name))continue
        const label=new TextEncoder().encode(name).length<116?name:'Collider'
        const id=unique(doc.bodies,label)
        const shape=capsule(position,nodes[end].position,width)
        doc.bodies.push({id,bone:name,...shape})
        byName.set(name,id)
        made.push(i)
    }
    if(!made.length)throw Error(tr('所选骨段均有碰撞体','All selected bones have colliders'))
    for(const i of made){
        const node=nodes[i]
        let parent=node.parent
        while(parent>=0&&!byName.has(nodes[parent].name))parent=nodes[parent].parent
        if(parent<0)continue
        const a=byName.get(nodes[parent].name),b=byName.get(node.name)
        const id=unique(doc.joints,'Joint')
        const end=nodes[indices.get(i)].position
        const axis=unit(sub(end,node.position)).map(rounded)
        doc.joints.push({id,type:'swing',a,b,pivot:node.position.map(rounded),axis,cone:45,min:-32,max:32})
    }
    return ['bodies',doc.bodies.length-made.length]
}

/** Generate one capsule per chosen bone. At branches the longest child defines the axis.
 * Existing colliders stay in the asset and may serve as the new chain's parent. */
export async function fit(v){
    const {nodes,allowed}=await skeleton(v)
    const src=v.source
    const children=nodes.map(()=>[])
    for(const [i,n] of nodes.entries())if(n.parent>=0)children[n.parent].push(i)
    const indices=new Map()
    for(const [i,node] of nodes.entries()){
        if(!allowed.includes(node.name))continue
        let best=.005
        for(const next of children[i]){
            const len=Math.hypot(...sub(nodes[next].position,node.position))
            if(len>=best&&len<=99){best=len;indices.set(i,next)}
        }
    }
    if(!indices.size)throw Error(tr('没有可生成的骨段','No eligible bones'))
    const fields=el('div','stack rig-add')
    const rows=Array.from(indices.keys(),i=>[i,nodes[i].name])
    const start=options(rows,rows.find(row=>row[1]==='Hips')?.[0]??rows[0][0])
    const mode=options([['one',tr('单个骨段','One bone')],['tree',tr('所有子骨段','All descendants')]],'one')
    const ratio=input(tr('半径比例','Radius ratio'),'0.18','number')
    ratio.min=.025;ratio.max=.4;ratio.step='any';ratio.required=true
    for(const [label,ctrl] of [[tr('起点','Start'),start],[tr('范围','Range'),mode],[tr('半径比例','Radius ratio'),ratio]]){
        const line=el('label','row')
        ctrl.setAttribute('aria-label',label)
        line.append(span(label,'fill'),ctrl);fields.append(line)
    }
    const hint=span('','small muted')
    fields.append(hint)
    let selected
    function fill(){
        const queue=[Number(start.value)]
        selected=new Map()
        for(const i of queue){
            if(mode.value==='tree')queue.push(...children[i])
            if(indices.has(i)&&!v.data.bodies.some(b=>b.bone===nodes[i].name))selected.set(i,indices.get(i))
        }
        hint.textContent=tr('新增 ','Add ')+selected.size+tr(' 个胶囊体，按层级连接。分支取最长子骨段，保留已有绑定。',' capsules and link them by hierarchy. Branches use the longest child. Existing bindings are preserved.')
    }
    start.onchange=mode.onchange=fill
    fill()
    if(await panel(tr('沿骨骼生成碰撞体','Generate colliders from bones'),fields,[['',tr('取消','Cancel')],['yes',tr('生成','Generate'),'primary','Boxes']])!=='yes')return
    if(!v.current()||v.source!==src)throw Error(tr('物理资产已更改','Physics asset changed'))
    if(!ratio.validity.valid)throw Error(tr('半径比例需要在 0.025 到 0.4 之间','Radius ratio must be between 0.025 and 0.4'))
    v.change((_,doc)=>generate(doc,nodes,selected,ratio.valueAsNumber))
    v.home()
}
