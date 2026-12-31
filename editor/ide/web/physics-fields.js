import {tr,state as S,act,el,span,btn,icon,base,input,guard} from './core.js'
import {field,choice,axes,toggle} from './rig-input.js'
import {current,zero,one,up,limits,angular,driven,tint,shapes,motion,kinds} from './physics-data.js'
import {add} from './physics-space.js'
import {modelFields,skeleton} from './physics-fit.js'
import {addBody,addJoint,remove,unique} from './physics-presets.js'

export const physicsTab=()=>S.tab?.kind==='physics'&&S.tab.mode!=='source'?S.tab:null
export function physicsHeader(body,add){
    const t=physicsTab()
    body.append(btn('Boxes',tr('模拟设置','Simulation'),()=>t.ph?.select('world',-1),base(t.path),'level-title',16))
    add('Plus',tr('新建刚体','New rigid body'),()=>t.ph&&addBody(t.ph))
    add('Link2',tr('新建关节','New joint'),()=>t.ph&&addJoint(t.ph))
}

export function physicsTree(list,filter,treeRow){
    const v=physicsTab()?.ph
    if(!v?.data)return
    const world=treeRow(tr('模拟设置','Simulation'),0,false,false,icon('SlidersHorizontal',15),v.group==='world','world')
    world.onclick=()=>v.select('world',-1)
    list.append(world)
    for(const group of ['bodies','joints']){
        const rows=v.data[group],body=group==='bodies'
        list.append(span((body?tr('刚体','Body'):tr('关节','Joints'))+' · '+rows.length,'ph-category'))
        for(const [i,r] of rows.entries()){
            const title=body?(r.bone||shapes[r.shape??'box']):r.a+' → '+r.b
            if(filter&&!(r.id+' '+title).toLowerCase().includes(filter.toLowerCase()))continue
            const symbol=icon(body?r.shape==='sphere'?'Circle':r.shape==='capsule'?'Cylinder':'Box':'Link2',14)
            symbol.style.color=body?tint(i,r):'#8fe4df'
            const row=treeRow(r.id,0,false,false,symbol,v.group===group&&v.index===i,group+i)
            row.title=title
            row.dataset.phItem=group+'-'+i
            row.append(span(body?motion[r.mode??'dynamic']:kinds[r.type??'ball'],'ph-tag'))
            row.onclick=()=>v.select(group,i)
            row.ondblclick=()=>{if(body)v.home(true);act.inspect('auto',true)}
            list.append(row)
        }
    }
}

function config(v,r){
    const set=key=>value=>v.change(item=>{item[key]=value})
    const vec=(box,key,label,init=zero)=>axes(box,label,r[key]??init,set(key))
    const num=(box,key,label,init,lo,hi)=>field(box,label,r[key]??init,set(key),[lo,hi,'any'])
    return {set,vec,num}
}

function bodyFields(root,v,b,group){
    const {set,vec,num}=config(v,b)
    const main=group(root,'Box',tr('碰撞体','Collider'))
    choice(main,tr('形状','Shape'),Object.entries(shapes),b.shape??'box',value=>v.change(row=>{
        row.shape=value
        if(value!=='capsule')delete row.length
        if(value==='box')delete row.radius
        else delete row.size
    }))
    choice(main,tr('运动','Motion'),Object.entries(motion),b.mode??'dynamic',value=>v.change(row=>{
        row.mode=value
        if(value==='static'){delete row.velocity;delete row.angular}
    }))
    vec(main,'position',tr('位置','Position'))
    vec(main,'rotation',tr('旋转（度）','Rotation (°)'))
    if(!b.shape||b.shape==='box')vec(main,'size',tr('尺寸','Dimensions'),one)
    else num(main,'radius',tr('半径','Radius'),.25,.001,50)
    if(b.shape==='capsule')num(main,'length',tr('柱段长度','Cylinder length'),.5,.001,100)
    const physical=group(root,'Activity',tr('动力学','Dynamics'))
    if((b.mode??'dynamic')==='dynamic')num(physical,'mass',tr('质量（千克）','Mass (kg)'),1,.001,1e5)
    num(physical,'friction',tr('摩擦系数','Friction'),.63,0,10)
    num(physical,'bounce',tr('恢复系数','Restitution'),.12,0,1)
    if(b.mode!=='static'){
        vec(physical,'velocity',tr('初速度（米/秒）','Velocity (m/s)'))
        vec(physical,'angular',tr('角速度（度/秒）','Angular speed (°/s)'))
    }
    const bind=group(root,'Route',tr('骨骼绑定','Bone binding'))
    if(v.skeleton){
        const names=v.skeleton.allowed.filter(n=>n===b.bone||!v.data.bodies.some(body=>body.bone===n))
        if(b.bone&&!names.includes(b.bone))names.unshift(b.bone)
        choice(bind,tr('骨骼名称','Bone name'),[['',tr('无','None')],...names],b.bone||'',set('bone'))
    }else{
        const name=input(tr('骨骼名称','Bone name'),b.bone||'')
        name.onchange=guard(()=>set('bone')(name.value.trim()))
        bind.append(name)
        if(v.data.model)bind.append(btn('Route',tr('读取骨架','Read skeleton'),()=>skeleton(v,true),tr('读取骨架','Read skeleton'),'solid'))
    }
}

function jointFields(root,v,j,group){
    const {set,vec,num}=config(v,j)
    const main=group(root,'Link2',tr('约束','Constraint'))
    const type=j.type??'ball'
    choice(main,tr('类型','Type'),Object.entries(kinds),type,x=>v.change(r=>{
        for(const key of ['axis','other','cone','drive','min','max'])delete r[key]
        r.type=x
        if(x==='distance')r.other=v.data.bodies.find(b=>b.id===r.b).position??zero
    }))
    for(const [k,title] of [['a',tr('刚体 A','Body A')],['b',tr('刚体 B','Body B')]])
        choice(main,title,v.data.bodies.map(b=>b.id),j[k],set(k))
    vec(main,'pivot',tr('锚点','Anchor'))
    if(type==='distance')vec(main,'other',tr('第二锚点','Second anchor'))
    else if(driven(type)||type==='swing')vec(main,'axis',tr('轴向','Axis'),up)
    toggle(main,tr('相连部件碰撞','Collide linked bodies'),j.collide??false,set('collide'))
    num(main,'breakForce',tr('断裂力（牛）','Break force (N)'),0,0,1e9)
    main.append(span(tr('0 表示不会断开','0 keeps the joint intact'),'small muted'))
    if(type==='ball'||type==='weld')return
    const a=angular(type),[lo,hi]=limits(type)
    const stops=group(root,'Move3d',a?tr('角度限制 · 度','Angle limits · deg'):tr('行程限制 · 米','Travel limits · m'))
    num(stops,'min',type==='swing'?tr('扭转下限','Min twist'):tr('下限','Lower limit'),lo,a?-180:type==='distance'?0:-1e5,type==='distance'?1e5:0)
    num(stops,'max',type==='swing'?tr('扭转上限','Max twist'):tr('上限','Upper limit'),hi,0,a?180:1e5)
    if(type==='swing')num(stops,'cone',tr('摆动半角','Swing half-angle'),45,0,180)
    if(!driven(type))return
    const box=group(root,'Gauge',tr('驱动','Drive')),d=j.drive
    choice(box,tr('模式','Mode'),[['off',tr('关闭','Off')],['velocity',tr('速度','Speed')],['position',tr('位置伺服','Position servo')]],d?(d.mode??'velocity'):'off',
        mode=>v.change(row=>{
            if(mode==='off')delete row.drive
            else row.drive={mode,target:0,limit:row.drive?.limit??50}
        }))
    if(!d)return
    const servo=d.mode==='position'
    const control=(key,title,init,lo,hi)=>field(box,title,d[key]??init,
        x=>v.change(r=>{r.drive[key]=x}),[lo,hi,'any'])
    control('target',servo?a?tr('目标角度','Target angle'):tr('目标位置','Target position'):a?tr('度/秒','deg/s'):tr('米/秒','m/s'),0,-1e5,1e5)
    control('limit',a?tr('扭矩上限','Torque limit'):tr('力上限','Force limit'),10,1e-9,1e9)
    if(servo){
        control('frequency',tr('响应频率','Response frequency'),5,1e-9,1000)
        control('damping',tr('阻尼比','Damping ratio'),1,0,20)
    }
}

export function physicsFields(root,v,group,heading){
    const r=current(v),body=v.group==='bodies'
    heading(root,'Boxes',base(v.tab.path),tr('物理资产 · ','Physics asset · ')+v.data.bodies.length+tr(' 个刚体',' bodies'))
    if(!r){
        const box=group(root,'SlidersHorizontal',tr('模拟设置','Simulation'))
        field(box,tr('时长（秒）','Duration (s)'),v.data.duration??4,x=>v.change((_,d)=>{d.duration=x}),[1/120,30,'any'])
        axes(box,tr('重力（米/秒²）','Gravity (m/s²)'),v.data.gravity??[0,-9.81,0],x=>v.change((_,d)=>{d.gravity=x}))
        modelFields(v,group(root,'Route',tr('骨骼绑定','Bone binding')))
    }else{
        const box=group(root,body?'Box':'Link2',body?tr('刚体','Body'):tr('关节','Joints'))
        field(box,tr('名称','Name'),r.id,x=>v.change((entry,d)=>{
            if(body)for(const j of d.joints)for(const key of ['a','b'])if(j[key]===entry.id)j[key]=x
            entry.id=x
        }))
        if(body)bodyFields(root,v,r,group)
        else jointFields(root,v,r,group)
        const actions=el('div','row')
        const del=btn('Trash2',tr('删除所选','Delete selection'),()=>remove(v),tr('删除','Delete'),'solid danger')
        del.disabled=body&&v.data.bodies.length<=1
        if(body)actions.append(btn('Copy',tr('复制刚体','Duplicate body'),()=>v.change((item,d)=>{
            const id=unique(d.bodies,item.id)
            const copy={...structuredClone(item),id,position:add(item.position??zero,[.25,.25,0])}
            delete copy.bone
            d.bodies.push(copy)
            return ['bodies',d.bodies.length-1]
        }),tr('复制','Copy'),'solid'))
        actions.append(el('div','fill'),del)
        root.append(actions)
    }
    if(!v.tab.editable)for(const input of root.querySelectorAll('input,button,select'))input.disabled=true
}
