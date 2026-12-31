import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'
import {modelPath} from './rig-data.js'

export const shapes={box:tr('盒体','Box'),sphere:tr('球体','Sphere'),capsule:tr('胶囊','Capsule')}
export const motion={static:tr('静态','Static'),dynamic:tr('动态','Dynamic'),kinematic:tr('运动学','Kinematic')}
export const kinds={ball:tr('球窝','Ball and socket'),weld:tr('固定','Fixed'),hinge:tr('铰链','Hinge'),slider:tr('滑轨','Slider'),distance:tr('距离','Distance'),swing:tr('摆动与扭转','Swing and twist')}
export const zero=[0,0,0],one=[1,1,1],up=[0,1,0]
export const angular=type=>type==='hinge'||type==='swing'
export const limits=type=>angular(type)?[-180,180]:type==='slider'?[-1,1]:[0,1]
export const driven=type=>type==='hinge'||type==='slider'
export const family=v=>v.group==='bodies'?v.data?.bodies:v.group==='joints'?v.data?.joints:null
export const current=v=>family(v)?.[v.index]
export const tint=(i,b)=>b.mode==='static'?'#7d8ca8':b.mode==='kinematic'?'#b8a0ed':
    ['#fa9865','#7baff8','#f2aa63','#e6c591','#f57358','#5ac1b0','#71c4da'][i%7]

function object(row,keys,title){
    if(!row||Array.isArray(row)||typeof row!=='object')throw Error(tr('应为对象 · ','Expected an object · ')+title)
    if(Object.values(row).includes(null))throw Error(title+tr(' · 不能使用空值',' · Null is not allowed'))
    const unknown=Object.keys(row).find(key=>!keys.includes(key))
    if(unknown!==undefined)throw Error(title+tr(' · 未知字段 ',' · Unknown field ')+unknown)
}
function number(x,a,b,name){
    if(!Number.isFinite(x)||x<a||x>b)throw Error(name+tr(' 需要在 ',' must be between ')+a+tr(' 到 ',' and ')+b+tr(' 之间',' inclusive'))
}
function vec(v,name,a=-1e4,b=1e4){
    if(!Array.isArray(v)||v.length!==3)throw Error(name+tr(' 需要三个分量',' needs three components'))
    v.forEach(x=>number(x,a,b,name))
}
const bytes=s=>new TextEncoder().encode(s).length
function identify(name,used,label,limit=128){
    if(typeof name!=='string'||!name.trim()||bytes(name)>limit||used.has(name))
        throw Error(label+tr(' 的名称无效或重复',' has a missing or duplicate name'))
    used.add(name)
}

function checkBody(b,ids,bones,i){
    const label=tr('刚体 ','Body ')+(i+1),shape=b?.shape??'box',mode=b?.mode??'dynamic'
    const extra=shape==='box'?['size']:shape==='sphere'?['radius']:['radius','length']
    object(b,['id','shape','mode','position','rotation','velocity','angular','friction','mass','bounce','bone',...extra],label)
    identify(b.id,ids,label)
    if(b.bone!==undefined&&b.bone!=='')identify(b.bone,bones,tr('绑定骨骼','Bind bone'),512)
    if(typeof shape!=='string'||typeof mode!=='string'||!Object.hasOwn(shapes,shape)||!Object.hasOwn(motion,mode))throw Error(b.id+tr(' · 刚体类型无效',' · Invalid body type'))
    if(shape==='box')vec(b.size??one,tr('尺寸','Dimensions'),.001,100)
    else number(b.radius??.25,.001,50,tr('半径','Radius'))
    if(shape==='capsule')number(b.length??.5,.001,100,tr('柱段长度','Cylinder length'))
    vec(b.position??zero,tr('位置','Position'))
    vec(b.rotation??zero,tr('旋转','Rotation'),-36000,36000)
    vec(b.velocity??zero,tr('速度','Speed'),-1000,1000)
    vec(b.angular??zero,tr('角速度','Angular speed'),-36000,36000)
    if(mode==='static'&&[...b.velocity??zero,...b.angular??zero].some(Boolean))throw Error(tr('静态刚体不能设置速度','A static body cannot have velocity'))
    number(b.mass??1,.001,1e5,tr('质量','Quality'))
    number(b.friction??.63,0,10,tr('摩擦系数','Friction'))
    number(b.bounce??.12,0,1,tr('恢复系数','Restitution'))
}

function checkJoint(j,doc,ids,used,i){
    const label=tr('关节 ','Joint ')+(i+1),type=j?.type??'ball'
    const extra=type==='distance'?['other','min','max']:type==='swing'?['axis','min','max','cone']:
        driven(type)?['axis','min','max','drive']:[]
    object(j,['id','a','b','type','pivot','collide','breakForce',...extra],label)
    identify(j.id,used,label)
    if(typeof type!=='string'||!Object.hasOwn(kinds,type))throw Error(label+tr(' · 关节类型无效',' · Invalid joint type'))
    if(j.a===j.b||!ids.has(j.a)||!ids.has(j.b))throw Error(j.id+tr(' 需要两个不同的刚体',' requires two distinct bodies'))
    if(!doc.bodies.some(b=>(b.id===j.a||b.id===j.b)&&(b.mode??'dynamic')==='dynamic'))
        throw Error(j.id+tr(' 至少需要一个动态刚体',' needs at least one dynamic body'))
    vec(j.pivot??zero,tr('锚点','Anchor'))
    if('collide' in j&&typeof j.collide!=='boolean')throw Error(tr('碰撞选项需要布尔值','Collision setting must be a boolean'))
    number(j.breakForce??0,0,1e9,tr('断裂力','Break force'))
    if(!extra.length)return
    if(type==='distance')vec(j.other,tr('第二锚点','Second anchor'))
    else{
        vec(j.axis??up,tr('轴向','Axis'))
        if(Math.hypot(...j.axis??up)<Math.sqrt(1e-7))throw Error(j.id+tr(' 的轴向不能为零',' requires a nonzero axis'))
    }
    const [lo,hi]=limits(type)
    const min=j.min??lo,max=j.max??hi
    number(min,angular(type)?-180:type==='distance'?0:-1e5,type==='distance'?1e5:0,tr('下限','Lower limit'))
    number(max,type==='distance'?Math.max(min,1e-5):0,angular(type)?180:1e5,tr('上限','Upper limit'))
    if(driven(type)&&(max-min)*(angular(type)?Math.PI/180:1)<1e-6)throw Error(tr('请增大限位范围','Increase the limit range'))
    if(type==='swing')number(j.cone??45,0,180,tr('摆动半角','Swing half-angle'))
    if(j.drive===undefined)return
    const d=j.drive
    object(d,d?.mode==='position'?['mode','target','limit','frequency','damping']:['mode','target','limit'],tr('驱动','Drive'))
    if(!['position','velocity'].includes(d.mode??'velocity'))throw Error(tr('未知驱动模式','Unknown drive mode'))
    number(d.target??0,-1e5,1e5,tr('驱动目标','Drive target'))
    number(d.limit??10,1e-9,1e9,tr('驱动上限','Drive limit'))
    number(d.frequency??5,1e-9,1000,tr('响应频率','Response frequency'))
    number(d.damping??1,0,20,tr('阻尼比','Damping ratio'))
}

/** Keep invalid edits in source mode. The runtime independently validates the same fields. */
export function readPhysics(text){
    const doc=checkedJSON(text,tr('物理资产','Physics asset'))
    object(doc,['version','model','duration','gravity','bodies','joints'],tr('物理资产','Physics asset'))
    if('model' in doc&&!modelPath(doc.model))throw Error(tr('需要 glTF 模型的相对路径','Use a relative path to a glTF model'))
    if(doc.version!==1)throw Error(tr('物理资产版本应为 1','Physics asset version must be 1'))
    number(doc.duration??4,1/120,30,tr('模拟时长','Simulation time'))
    vec(doc.gravity??[0,-9.81,0],tr('重力','Gravity'),-1000,1000)
    if(!Array.isArray(doc.bodies)||!doc.bodies.length||doc.bodies.length>128)throw Error(tr('需要 1 到 128 个刚体','Expected 1 to 128 bodies'))
    if(!('joints' in doc))doc.joints=[]
    if(!Array.isArray(doc.joints)||doc.joints.length>256)throw Error(tr('关节数量不能超过 256','Up to 256 joints'))
    const ids=new Set(),bones=new Set(),used=new Set()
    doc.bodies.forEach((b,i)=>checkBody(b,ids,bones,i))
    doc.joints.forEach((j,i)=>checkJoint(j,doc,ids,used,i))
    return doc
}

export function encodePhysics(data){
    const text=JSON.stringify(data,null,2)+'\n'
    readPhysics(text)
    return text
}
