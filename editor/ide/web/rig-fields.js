import {tr,act,el,btn,span,base} from './core.js'
import {keyIndex,kinds,modes,reach,rounded,inputs,resolve} from './rig-data.js'
import {choice,field,axes,toggle,weight} from './rig-input.js'
import {setGoal} from './rig-key.js'
import {addControl,names,tips} from './rig-create.js'
import {pinFields,bodyFields} from './rig-body.js'
import {pins,prune} from './rig-paths.js'
import {transferTools} from './rig-transfer.js'

function list(v,box){
    for(const [i,c] of v.data.controls.entries()){
        const row=el('div','row rig-item')
        const button=btn('Crosshair',tr('选择 ','Select ')+c.name,()=>v.select(i),c.name,'fill',14)
        button.setAttribute('aria-pressed',v.selected===i)
        button.dataset.control=i
        row.append(button,span(kinds[c.type],'small muted'))
        box.append(row)
    }
    box.append(btn('Plus',tr('添加骨骼控制','Add rig control'),()=>addControl(v),tr('添加控制','Add control'),'solid action'))
}
function reorder(v,to){
    const data=structuredClone(v.data)
    const [item]=data.controls.splice(v.selected,1)
    if(to>=0)data.controls.splice(to,0,item)
    if(to<0&&item.type==='pin'){
        if(!v.pose&&pins(data).length)throw Error(tr('等待模型载入或切换源码修复目标','Wait for the model or fix the target in Code'))
        prune(data,v.pose?.nodes)
    }
    v.update(data,to<0?Math.max(0,Math.min(v.selected,data.controls.length-1)):to)
}
function properties(v,c,box){
    const edit=v.edit,nodes=v.pose?.nodes||[]
    const goal=v.pose?.hints[v.selected]?.target||inputs(c)||[0,0,0]
    const i=keyIndex(c,v.time)
    const key=c.keys?.[i]
    field(box,tr('名称','Name'),c.name,name=>edit(x=>{x.name=name}))
    if(c.type==='shape'){
        const shapes=[...new Set((v.pose?.shapes||[]).map(n=>n.name))]
        choice(box,tr('表情','Expression'),shapes,c.shape,shape=>edit(x=>{x.shape=shape}))
    }else if(c.type==='pin')pinFields(box,v,c)
    else{
        const all=names(nodes)
        choice(box,tr('骨骼','Rig'),all,c.bone,bone=>edit(x=>{
            if(reach(x.type)){
                const valid=tips(nodes,bone,x.type)
                if(!valid.length)throw Error(tr('该骨骼下没有可用的末端','No valid endpoints below this bone'))
                x.tip=valid[0]
            }
            x.bone=bone
        }))
        if(reach(c.type))choice(box,tr('末端','Tip'),tips(nodes,c.bone,c.type),c.tip,tip=>edit(x=>{x.tip=tip}))
    }
    weight(box,tr('控制权重','Control weight'),c.weight??1,amount=>edit(x=>{x.weight=amount})).id='rig-weight'
    const write=p=>edit(x=>setGoal(x,p,v.time))
    if(c.type==='shape')field(box,tr('表情值','Morph value'),goal[0],n=>write([n,0,0]),[-2,2,'any'])
    else axes(box,c.type==='turn'?tr('局部旋转 °','Local rotation °'):tr('目标点','Target'),goal,write)
    if(reach(c.type))axes(box,tr('弯曲参考点','Pole target'),c.pole||[0,1,0],p=>edit(x=>{x.pole=p}))
    if(c.type==='look'){
        field(box,tr('偏航限制 °','Yaw limit °'),c.yaw??70,yaw=>edit(x=>{x.yaw=yaw}),[0,180,'any'])
        field(box,tr('俯仰限制 °','Pitch limit °'),c.pitch??45,pitch=>edit(x=>{x.pitch=pitch}),[0,90,'any'])
    }
    if(key){
        box.append(span(tr('关键帧 · ','Keyframe · ')+key.time.toFixed(3)+' s','small accent'))
        choice(box,tr('插值','Interpolation'),Object.entries(modes),key.ease??'linear',mode=>edit(x=>{x.keys[i].ease=mode}))
        weight(box,tr('帧权重','Frame weight'),key.weight??1,w=>edit(x=>{x.keys[i].weight=w}))
    }
    const actions=el('div','row')
    const up=btn('ArrowUp',tr('提前求解','Solve earlier'),()=>reorder(v,v.selected-1))
    const down=btn('ArrowDown',tr('推后求解','Solve later'),()=>reorder(v,v.selected+1))
    up.disabled=v.selected===0;down.disabled=v.selected>=v.data.controls.length-1
    actions.append(up,down,el('i','fill'),btn('Trash2',tr('删除当前控制','Delete control'),()=>reorder(v,-1),tr('移除','Remove'),'small',14))
    box.append(actions)
}

export function rigFields(root,v,group,heading){
    const data=v.data,c=data.controls[v.selected]
    heading(root,'Route',base(v.tab.path),tr('骨骼控制 · ','Rig · ')+(v.pose?.nodes?.length??0)+tr(' 个节点',' nodes'))
    const stack=group(root,'Layers',tr('求解顺序','Solve order'),data.controls.length)
    list(v,stack)
    const selected=v.pose?.nodes?.[v.bone]
    if(selected)stack.append(span(selected.name+' · '+selected.position.map(rounded).join('  '),'small muted truncate'))
    if(c)properties(v,c,group(root,'Target',kinds[c.type],c.name))
    if(data.body)bodyFields(group(root,'GitFork',tr('联合求解','Joint solve'),pins(data).length+' / 8'),v)
    transferTools(v,group(root,'Link',tr('动画重定向','Retargeting')))
    const model=group(root,'Cuboid',tr('绑定模型','Bind model'))
    const path=resolve(v.tab,data.model)
    model.append(btn('ExternalLink',path,()=>act.open(path),data.model,'solid action'))
    toggle(model,tr('循环控制曲线','Loop control curves'),data.loop??false,loop=>v.update({...data,loop}))
}
