import {tr,act,el,btn,span,base} from './core.js'
import {field,choice,toggle} from './rig-input.js'
import {contactFields} from './match-contact.js'
import {libraryFields} from './match-libraries.js'
import {resolve} from './rig-data.js'
import {weights,label,descendants,unique} from './match-data.js'

function properties(v,box){
    const c=v.data.clips[v.selected]
    const edit=fn=>v.edit(next=>fn(next.clips[v.selected]))
    field(box,tr('动作名称','Motion name'),label(c),name=>edit(item=>{item.name=name}))
    const sources=unique(v.model?.mesh?.clips||[])
    const names=new Set([c.clip,...sources])
    choice(box,tr('源片段','Source clip'),[...names],c.clip,clip=>edit(item=>{item.clip=clip}))
    field(box,tr('播放倍率','Playback speed'),c.playRate??1,rate=>edit(item=>{item.playRate=rate}),[.1,4,'any'])
    toggle(box,tr('循环播放','Loop'),c.loop??true,loop=>edit(item=>{item.loop=loop}))
    const driven=c.velocity!==undefined||c.turn!==undefined
    toggle(box,tr('自定速度','Custom velocity'),driven,enabled=>edit(item=>{
        if(enabled)item.velocity=[0,0]
        else{delete item.velocity;delete item.turn}
    }))
    if(driven){
        for(const [i,title] of [tr('向右 m/s','Right (m/s)'),tr('向前 m/s','Forward (m/s)')].entries()){
            field(box,title,c.velocity?.[i]??0,x=>edit(item=>{
                item.velocity??=[0,0]
                item.velocity[i]=x
            }),[-1000,1000,'any'])
        }
        field(box,tr('转向 °/s','Turn (°/s)'),c.turn??0,x=>edit(item=>{item.turn=x}),[-1080,1080,'any'])
    }else box.append(span(tr('从动画根节点提取位移和朝向。','Extract position and orientation from the animation root.'),'small muted'))
    const bar=el('div','row')
    const up=btn('ArrowUp',tr('向前移动','Move up'),()=>v.reorder(v.selected-1))
    const down=btn('ArrowDown',tr('向后移动','Move down'),()=>v.reorder(v.selected+1))
    const remove=btn('Trash2',tr('移除动作片段','Remove clip'),()=>v.reorder(-1),tr('移除','Remove'),'small',14)
    up.disabled=v.selected===0
    down.disabled=v.selected===v.data.clips.length-1
    remove.disabled=v.data.clips.length<2
    bar.append(up,down,btn('Plus',tr('添加动作片段','Add clip'),v.add,tr('添加','Add'),'small',14),el('i','fill'),remove)
    box.append(bar)
}

function joints(v,box){
    const nodes=v.pose?.nodes||[],available=unique(nodes)
    const {root,bones}=v.data
    const change=name=>v.edit(d=>{
        const allowed=new Set(descendants(nodes,name))
        const list=available.filter(x=>allowed.has(x))
        if(!list.length)throw Error(tr('请选择有命名子关节的根骨骼','Select a root bone with named child joints'))
        d.root=name
        if(d.plant?.feet.some(f=>!allowed.has(f)))throw Error(tr('请先移除新运动根节点之外的落脚点','Remove foot contacts outside the new root first'))
        d.bones=d.bones.filter(b=>allowed.has(b))
        if(!d.bones.length)d.bones.push(list[0])
    })
    choice(box,tr('运动根节点','Motion root'),[...new Set([root,...available])],root,change)
    const all=new Set(descendants(nodes,root))
    const choices=available.filter(x=>all.has(x)&&!bones.includes(x))
    const active=nodes[v.bone]?.name
    for(const [i,name] of bones.entries()){
        const row=el('div','row rig-item')
        const select=btn('Crosshair',tr('查看关节 ','View joint ')+name,()=>v.pick(nodes.findIndex(n=>n.name===name)),
            name,'fill',14)
        select.setAttribute('aria-pressed',active===name)
        const remove=btn('X',tr('移除关节 ','Remove joint ')+name,()=>v.edit(d=>d.bones.splice(i,1)),'','tiny',14)
        remove.disabled=bones.length<2
        row.append(select,remove)
        box.append(row)
    }
    if(choices.length&&bones.length<12){
        if(choices.includes(active))box.append(btn('Plus',tr('加入所选关节','Add selected joint'),()=>v.edit(d=>d.bones.push(active)),
            tr('加入 ','Add ')+active,'solid action',14))
        choice(box,tr('新增通道','New channel'),[['',tr('选择关节','Choose joint')],...choices],'',name=>{if(name)v.edit(d=>d.bones.push(name))})
    }
}

function settings(v,group,root){
    const data=v.data
    const props=group(root,'Route',tr('轨迹与检索','Trajectory and search'))
    field(props,tr('预测秒数','Prediction (s)'),data.samples.join(', '),value=>v.edit(d=>{
        d.samples=value.trim().split(/[\s,，]+/).map(Number)
    }))
    for(const [key,title,def,lo,hi,step] of [
        ['rate',tr('每秒采样','Samples per second'),24,8,60,1],['interval',tr('检索间隔 s','Query interval (s)'),.1,0,1,'any'],
        ['fade',tr('混合时间 s','Blend time (s)'),.14,0,2,'any'],['penalty',tr('切换代价','Switch cost'),.08,0,1000,'any']
    ])field(props,title,data[key]??def,x=>v.edit(d=>{d[key]=x}),[lo,hi,step])
    const play=toggle(props,tr('原地播放','In place'),data.inPlace??true,b=>v.edit(d=>{d.inPlace=b}))
    play.disabled=!!data.plant
    if(play.disabled)play.title=tr('移除全部落脚点后可关闭原地播放','Remove all foot contacts to disable in-place playback')
    const cost=group(root,'SlidersHorizontal',tr('匹配权重','Weights'))
    const captions={trajectory:tr('轨迹位置','Trajectory position'),facing:tr('朝向','Orientation'),pose:tr('姿势','Pose'),velocity:tr('关节速度','Joint velocity')}
    for(const [key,title] of Object.entries(captions)){
        field(cost,title,data.weights?.[key]??weights[key],x=>v.edit(d=>{
            d.weights??={}
            d.weights[key]=x
        }),[0,1000,'any'])
    }
}

export function matchFields(root,v,group,heading){
    const {clips,bones,model}=v.data
    heading(root,'Activity',base(v.tab.path),tr('动作匹配 · ','Motion matching · ')+clips.length+tr(' 个片段',' clips'))
    const clip=group(root,'Layers',tr('片段属性','Clip properties'),v.selected+1+' / '+clips.length)
    choice(clip,tr('当前动作','Current motion'),clips.map((c,i)=>[i,label(c)]),v.selected,index=>v.select(+index))
    properties(v,clip)
    libraryFields(v,group(root,'Layers',tr('关联动作库','Linked libraries'),(v.data.libraries?.length??0)+' / 15'))
    contactFields(v,group(root,'Crosshair',tr('足部锁定','Foot locks'),(v.data.plant?.feet.length??0)+' / 8'))
    settings(v,group,root)
    joints(v,group(root,'GitFork',tr('姿势通道','Pose channels'),bones.length+' / 12'))
    const target=group(root,'Cuboid',tr('绑定模型','Bind model'))
    const path=resolve(v.tab,model)
    target.append(btn('ExternalLink',path,()=>act.open(path),model,'solid action'))
}
