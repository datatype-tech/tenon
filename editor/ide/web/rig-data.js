import {checkedJSON} from './json-data.js'
import {tr,act,file,dir,base,createAsset} from './core.js'

export const kinds={ik:tr('双骨 IK','Two-bone IK'),chain:tr('多节链','Chain IK'),pin:tr('多目标 IK','Multi-target IK'),look:tr('注视','Look at'),turn:tr('局部旋转','Local rotation'),shape:tr('表情','Expression')}
export const modes={linear:tr('线性','Linear'),smooth:tr('平滑','Smooth'),cubic:tr('三次','Cubic'),step:tr('保持','Hold')}
export const rounded=n=>Math.round(n*1e5)/1e5
export const pointKind=k=>['chain','ik','look','pin'].includes(k)
export const reach=k=>k==='chain'||k==='ik'
export const inputs=c=>c.type==='shape'?[c.value??0,0,0]:c.target
export const keyIndex=(c,t)=>c.keys?.findIndex(k=>Math.abs(k.time-t)<.0001)??-1
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi
const vector=p=>Array.isArray(p)&&p.length===3&&p.every(n=>number(n,-1e8,1e8))
const label=x=>typeof x==='string'&&!!x.trim()
const object=x=>x&&typeof x==='object'&&!Array.isArray(x)
const fields=(o,allowed)=>object(o)&&Object.keys(o).every(k=>o[k]!==null&&allowed.includes(k))
const assetPath=name=>label(name)&&!/[:\\\x00-\x1f]/.test(name)&&
    new TextEncoder().encode(name).length<=4095&&!name.split('/').some(x=>!x||x==='.')
export const modelPath=name=>assetPath(name)&&/\.(glb|gltf)$/.test(name)
export const libraryPath=name=>assetPath(name)&&name.endsWith('.match.json')
export const libraryFile=(tab,name)=>locate(tab,name,libraryPath)
export const resolve=(tab,name)=>locate(tab,name,modelPath)
function locate(tab,name,valid){
    const parts=dir(tab.path).split('/')
    if(parts[0]!=='assets'||!valid(name))throw Error(tr('骨骼资源路径无效','Invalid rig asset path'))
    for(const p of name.split('/')){
        if(p==='..'){
            if(parts.length<2)throw Error(tr('骨骼模型路径超出 assets','Skeletal model path leaves assets'))
            parts.pop()
        }else parts.push(p)
    }
    return parts.join('/')
}
export async function openRig(model){
    const path=model.replace(/\.(glb|gltf)$/i,'.rig.json')
    if(!file(path)){
        const data={version:1,model:base(model),controls:[]}
        await createAsset({path,text:JSON.stringify(data,null,2)+'\n',folder:false})
        await act.refresh()
    }
    await act.open(path,'visual')
}

function item(c){
    const common=['type','name','weight','keys']
    if(!object(c)||!Object.hasOwn(kinds,c.type)||!label(c.name)||
        new TextEncoder().encode(c.name).length>128||!number(c.weight??1,0,1))return false
    const shape=c.type==='shape'
    if(shape){
        if(!fields(c,[...common,'shape','value'])||!label(c.shape)||!number(c.value??0,-2,2))return false
    }else{
        const allowed=reach(c.type)?['tip','pole']:c.type==='look'?['yaw','pitch']:c.type==='pin'?['lock','pole']:[]
        if(!fields(c,[...common,'bone','target',...allowed])||!label(c.bone))return false
        if((c.target!==undefined||!c.keys)&&!vector(c.target))return false
        if(reach(c.type)&&(!label(c.tip)||c.tip===c.bone))return false
        if('pole' in c&&!vector(c.pole)||'lock' in c&&typeof c.lock!=='boolean')return false
        if(!number(c.yaw??70,0,180)||!number(c.pitch??45,0,90))return false
    }
    if(c.keys===undefined)return true
    return Array.isArray(c.keys)&&c.keys.length>0&&c.keys.length<=1024&&c.keys.every((k,i)=>
        fields(k,['time',shape?'value':'target','ease','weight'])&&number(k.time,0,86400)&&
        (!i?k.time===0:k.time>c.keys[i-1].time)&&Object.hasOwn(modes,k.ease??'linear')&&
        number(k.weight??1,0,1)&&(shape?number(k.value,-2,2):vector(k.target)))
}

function transfer(t){
    if(!fields(t,['model','clip','loop','face','weight','bones','shapes','root','ratio'])||
        !modelPath(t.model)||!label(t.clip)||!number(t.weight??1,0,1)||!number(t.ratio??1,0,10000)||
        t.root!==undefined&&typeof t.root!=='string')return false
    for(const key of ['face','loop'])if(key in t&&typeof t[key]!=='boolean')return false
    for(const key of ['bones','shapes'])if(key in t&&(!object(t[key])||
        Object.keys(t[key]).length>1024||Object.entries(t[key]).some(([k,v])=>!k||typeof v!=='string')))return false
    return true
}

/** Mirror body settings accepted by the runtime before resolving glTF nodes. */
function validBody(doc){
    const list=doc.controls.filter(c=>c.type==='pin')
    if(!list.length)return !('body' in doc)
    const body=doc.body
    const bone=name=>label(name)&&new TextEncoder().encode(name).length<=128
    if(!fields(body,['root','pull','travel','iterations','limits','tolerance'])||!bone(body.root)||
        !number(body.travel??0,0,1e6)||!number(body.pull??.2,0,1)||!number(body.tolerance??.0005,1e-7,1)||
        !number(body.iterations??24,1,64)||!Number.isInteger(body.iterations??24))return false
    const limits=body.limits??[]
    if(list.length>8||!list.every(c=>bone(c.bone)&&c.bone!==body.root)||
        new Set(list.map(c=>c.bone)).size!==list.length||!Array.isArray(limits)||limits.length>96)return false
    const range=l=>!('min' in l||'max' in l)||
        vector(l.min)&&vector(l.max)&&l.min.every(n=>number(n,-180,0))&&l.max.every(n=>number(n,0,180))
    return limits.every(l=>fields(l,['bone','stiffness','angle','min','max'])&&bone(l.bone)&&range(l)&&
        number(l.angle??180,0,180)&&number(l.stiffness??0,0,1))&&new Set(limits.map(l=>l.bone)).size===limits.length
}

export function readRig(text){
    const doc=checkedJSON(text,tr('骨骼控制','Rig'))
    if(!fields(doc,['version','model','loop','controls','transfer','body'])||doc.version!==1||!modelPath(doc.model)||
        !Array.isArray(doc.controls)||doc.controls.length>128||'loop' in doc&&typeof doc.loop!=='boolean')
        throw Error(tr('控制文件需要版本 1、相对模型路径和不超过 128 个控制项','Expected version 1, a relative model path and up to 128 controls'))
    if('transfer' in doc&&!transfer(doc.transfer))throw Error(tr('重定向的模型、动画或映射无效','Invalid retarget model, animation or mapping'))
    const names=new Set()
    for(const [i,c] of doc.controls.entries()){
        if(!item(c)||names.has(c.name))throw Error(tr('第 ','Control ')+(i+1)+tr(' 项无效 · 检查名称、骨骼、权重与关键帧',' is invalid. Check name, bones, weight and keyframes.'))
        names.add(c.name)
    }
    if(!validBody(doc))throw Error(tr('多目标 IK 需要一个求解根、1 至 8 个不同目标和有效的关节限制','Multi-target IK needs a root, 1 to 8 distinct targets and valid joint limits'))
    return doc
}

export function encodeRig(data){
    const text=JSON.stringify(data,null,2)+'\n'
    if(new TextEncoder().encode(text).length>1048576)throw Error(tr('控制文件最多 1 MiB','Rig files are limited to 1 MiB'))
    readRig(text)
    return text
}
