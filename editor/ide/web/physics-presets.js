import {tr,act,base,createAsset,file,join} from './core.js'
import {ask,chooser,confirm} from './dialogs.js'
import {angular,current,encodePhysics,family,kinds,shapes,zero} from './physics-data.js'
import {add} from './physics-space.js'

const floor=()=>({id:'Floor',mode:'static',size:[6,.16,3],position:[0,-.08,0]})

/** Give each limb an explicit collider and one anatomical constraint. */
export function figure(){
    const bodies=[floor()],joints=[]
    function link(id,parent,position,pivot,radius,length,axis,hinge=false,angle=0){
        const shape=length?'capsule':'sphere'
        const b={id,bone:id,position,shape,radius,mass:Math.max(1,Math.round(radius*30))}
        if(length)b.length=length
        if(angle)b.rotation=[0,0,angle]
        bodies.push(b)
        if(!parent)return
        joints.push({id:id+'Joint',type:hinge?'hinge':'swing',a:parent,b:id,pivot,axis,
            min:hinge?-6:-32,max:hinge?115:32,...hinge?{}:{cone:45}})
    }
    link('Hips',null,[0,1.52,0],null,.18,.18)
    link('Chest','Hips',[0,2,0],[0,1.74,0],.205,.29,[0,1,0])
    link('Head','Chest',[0,2.53,0],[0,2.34,0],.18,0,[0,1,0])
    for(const side of [-1,1]){
        const name=side<0?'Left':'Right',upper=name+'Arm',thigh=name+'UpLeg'
        link(upper,'Chest',[side*.46,2.09,0],[side*.23,2.09,0],.083,.31,[side,0,0],false,90)
        link(name+'ForeArm',upper,[side*.93,2.09,0],[side*.7,2.09,0],.076,.31,[0,0,-side],true,90)
        link(thigh,'Hips',[side*.142,1.08,0],[side*.142,1.34,0],.105,.33,[0,-1,0])
        link(name+'Leg',thigh,[side*.142,.53,0],[side*.142,.8,0],.088,.34,[1,0,0],true)
    }
    bodies[2].velocity=[.5,0,1.3]
    return {version:1,duration:3,bodies,joints}
}

function pendulum(){
    return {version:1,duration:5,bodies:[floor(),
        {id:'Beam',mode:'static',position:[0,3,0],size:[3.4,.21,.35]},
        {id:'Rod',shape:'capsule',position:[0,2.15,0],radius:.08,length:1.4},
        {id:'Weight',shape:'sphere',position:[0,1.27,0],radius:.32,mass:3,velocity:[3,0,0]}],
    joints:[{id:'Hinge',type:'hinge',a:'Beam',b:'Rod',pivot:[0,2.95,0],axis:[0,0,1],min:-75,max:75},
        {id:'Fastener',type:'weld',a:'Rod',b:'Weight',pivot:[0,1.47,0]}]}
}

async function save(folder,name,doc){
    const prefix=join(folder,name)
    let path=prefix+'.physics.json',n=2
    while(file(path))path=prefix+(n++)+'.physics.json'
    path=await ask(tr('新建物理资产','New physics asset'),path,tr('保存在 assets 下，使用 .physics.json 后缀','Save under assets with the .physics.json extension'),tr('创建','Create'),[folder.length+1,path.length-13])
    if(!path)return
    if(!path.startsWith('assets/')||!path.endsWith('.physics.json')||base(path)==='.physics.json'||file(path))
        throw Error(tr('请填写 assets 下未使用的 .physics.json 文件名','Enter an unused .physics.json name under assets'))
    await createAsset({path,text:encodePhysics(doc)})
    await act.refresh()
    await act.open(path,'visual')
}

export function createPhysics(folder='assets'){
    if(folder!=='assets'&&!folder.startsWith('assets/'))folder='assets'
    const models=[[tr('摆锤','Pendulum'),'Pendulum',pendulum],[tr('布娃娃','Ragdoll'),'Ragdoll',figure],[tr('空白平台','Empty platform'),'Platform',()=>({version:1,bodies:[floor()]})]]
    chooser(tr('物理资产模板','Physics template'),q=>models.filter(r=>r.join(' ').includes(q)).map(([label,name,make])=>({
        label,detail:name,icon:'Boxes',run:()=>save(folder,name,make())
    })),tr('搜索物理模板','Search physics templates'))
}

export function unique(entries,prefix){
    let name=prefix,i=2
    while(entries.some(b=>b.id===name))name=prefix+(i++)
    return name
}

export function addBody(v){
    chooser(tr('新建刚体','New rigid body'),q=>Object.entries(shapes).filter(([id,n])=>(id+n).includes(q)).map(([shape,label])=>({
        label,detail:shape,icon:'Box',run:()=>v.change((_,doc)=>{
            const id=unique(doc.bodies,shape[0].toUpperCase()+shape.slice(1))
            doc.bodies.push({id,shape,position:[.8,v.camera.target[1]+1,.1]})
            return ['bodies',doc.bodies.length-1]
        })
    })),tr('搜索碰撞体','Search colliders'))
}

export function addJoint(v){
    const rows=v.data.bodies,primary=v.group==='bodies'&&current(v)
    const b=primary&&(primary.mode??'dynamic')==='dynamic'?primary:rows.find(b=>(b.mode??'dynamic')==='dynamic')
    const a=primary&&primary!==b?primary:rows.findLast(x=>x!==b)
    if(!a||!b)throw Error(tr('请先添加至少两个刚体，其中一个为动态刚体','Add at least two bodies including a dynamic body'))
    chooser(tr('新建关节','New joint'),q=>Object.entries(kinds).filter(([id,n])=>(id+n).includes(q)).map(([type,label])=>({
        label,detail:a.id+' → '+b.id,icon:'Link2',run:()=>v.change((_,doc)=>{
            const pivot=add(a.position??zero,b.position??zero).map(n=>n/2)
            const j={id:unique(doc.joints,'Joint'),type,a:a.id,b:b.id,pivot}
            if(angular(type))j.axis=[0,0,1]
            if(type==='distance'){
                j.pivot=a.position??zero
                j.other=b.position??zero
                j.max=Math.max(.001,Math.hypot(...add(j.other,j.pivot,-1)))
            }
            doc.joints.push(j)
            return ['joints',doc.joints.length-1]
        })
    })),tr('搜索约束类型','Search constraint types'))
}

export async function remove(v){
    const row=current(v),body=v.group==='bodies',source=v.source
    if(!row)return
    const refs=v.data.joints.filter(j=>j.a===row.id||j.b===row.id)
    if(body&&refs.length&&!await confirm(tr('删除刚体 ','Delete body ')+row.id,tr('同时移除 ','Also remove ')+refs.length+tr(' 个相连的关节。',' connected joints.'),tr('删除','Delete'),true))return
    if(row!==current(v)||source!==v.source)throw Error(tr('选择已改变，请重试','Selection changed. Try again.'))
    v.change((item,doc)=>{
        doc[v.group].splice(v.index,1)
        if(body)doc.joints=doc.joints.filter(j=>j.a!==item.id&&j.b!==item.id)
        return family(v).length>1?[v.group,Math.max(0,v.index-1)]:['world',-1]
    })
}
