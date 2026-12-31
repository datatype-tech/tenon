/** Share database validation between the inspector, asset graph and source diagnostics. */
import {checkedJSON} from './json-data.js'
import {modelPath,libraryPath,libraryFile,resolve} from './rig-data.js'
import {tr,act,file,base,api,createAsset} from './core.js'

import {validOutline} from './sole-data.js'

export const weights={trajectory:3,facing:.5,pose:1,velocity:.05}
export const label=c=>c.name??c.clip
const size=s=>new TextEncoder().encode(s).length
const name=s=>typeof s==='string'&&!!s&&size(s)<=256
const range=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b
const array=(list,limit)=>Array.isArray(list)&&range(list.length,1,limit)
const keys=(o,allowed)=>o&&typeof o==='object'&&!Array.isArray(o)&&
    Object.keys(o).every(k=>o[k]!==null&&allowed.includes(k))

function validTransfer(t){
    if(!keys(t,['bones','shapes','face','ratio'])||typeof (t.face??true)!=='boolean'||
        !range(t.ratio??1,0,10000)||t.face===false&&'shapes' in t)return false
    for(const map of [t.bones??{},t.shapes??{}]){
        if(!map||typeof map!=='object'||Array.isArray(map)||Object.keys(map).length>1024)return false
        if(!Object.entries(map).every(([a,b])=>name(a)&&(b===''||name(b))))return false
    }
    return true
}

export function readMatch(text){
    const data=checkedJSON(text,tr('动作匹配','Motion matching'))
    if(!keys(data,['version','model','root','bones','samples','rate','interval','fade','penalty','weights',
        'clips','inPlace','plant','libraries'])||data.version!==1||!modelPath(data.model)||!name(data.root))
        throw Error(tr('动作匹配需要版本 1、模型相对路径和根骨骼名称','Motion matching requires version 1, a relative model path and root bone name'))
    const {bones,samples,clips,rate=24,weights:w={},interval=.1,fade=.14,penalty=.08,inPlace=true}=data
    if(!Number.isInteger(rate)||!range(rate,8,60)||!range(interval,0,1)||!range(fade,0,2)||
        !range(penalty,0,1000)||typeof inPlace!=='boolean')throw Error(tr('采样率、查询间隔或过渡参数无效','Invalid sample rate, query interval or blend'))
    if(!array(bones,12)||!bones.every(name)||new Set([data.root,...bones]).size!==bones.length+1)
        throw Error(tr('选择 1 至 12 个不同的姿势关节，根骨骼不能重复选择','Choose 1 to 12 distinct pose joints other than the root'))
    if(!array(samples,6)||!samples.every((t,i)=>range(t,0,3)&&t>(samples[i-1]??0)))
        throw Error(tr('输入 1 至 6 个递增的预测时间，范围大于 0 至 3 秒','Use 1 to 6 increasing prediction times above 0 and up to 3 seconds'))
    if(!keys(w,Object.keys(weights))||!Object.values(w).every(n=>range(n,0,1000))||
        !Object.values({...weights,...w}).some(n=>n>0))throw Error(tr('各项权重在 0 至 1000 之间，至少一项大于零','Set weights from 0 to 1,000 with at least one positive weight'))
    if('plant' in data){
        const p=data.plant
        if(!inPlace||!keys(p,['feet','touch','lift','reach','speed','fade','pelvis','sole','toes'])||
            !array(p.feet,8)||new Set(p.feet).size!==p.feet.length||!p.feet.every(name)||
            !range(p.touch??.008,0,1)||!range(p.lift??.028,0,1)||(p.touch??.008)>=(p.lift??.028)||
            !range(p.reach??.1,.001,2)||!range(p.speed??.55,0,20)||!range(p.fade??.045,0,1)||
            !range(p.pelvis??.06,0,.5))throw Error(tr('足部锁定需要原地播放、1 到 8 个脚部关节，离地高度须大于着地高度','Foot locks require in-place playback, 1 to 8 foot joints and a lift height above the plant height'))
        if(Object.hasOwn(p.sole??{},'points')){
            if(!keys(p.sole,['points'])||!validOutline(p.sole.points))
                throw Error(tr('鞋底需有 3 到 16 个不共线的采样点，间距至少 1 mm，坐标范围 ±50 cm',
                    'Use 3–16 non-collinear probes, at least 1 mm apart, within ±50 cm of the ankle'))
        }else if('sole' in p&&(!keys(p.sole,['toe','heel','width'])||!Object.values(p.sole).every(n=>range(n,.01,.5))))
            throw Error(tr('前掌、脚跟长度及鞋底全宽需在 0.01 至 0.5 米之间','Toe, heel and full sole width must be 0.01 to 0.5 metres'))
        if('toes' in p){
            const feet=new Set(),joints=new Set()
            if(!p.sole||!array(p.toes,p.feet.length))
                throw Error(tr('脚趾绑定需要先设置脚底采样','Enable sole sampling before binding toe joints'))
            for(const row of p.toes){
                if(!keys(row,['foot','joint','limit'])||!p.feet.includes(row.foot)||!name(row.joint)||
                    p.feet.includes(row.joint)||feet.has(row.foot)||joints.has(row.joint)||
                    !range(row.limit??35,.01,60))throw Error(tr('每个落脚点可绑定一个独立脚趾，弯曲上限为 0.01° 至 60°',
                        'Bind a distinct toe to each foot. Bend limits range from 0.01° to 60°.'))
                feet.add(row.foot)
                joints.add(row.joint)
            }
        }
    }
    if('libraries' in data){
        const ids=new Set(),paths=new Set()
        if(!Array.isArray(data.libraries)||data.libraries.length>15)throw Error(tr('最多关联 15 个外部动作库','Link up to 15 external motion libraries'))
        for(const ref of data.libraries){
            if(!keys(ref,['name','source','transfer'])||!name(ref.name)||size(ref.name)>128||ref.name==='*'||
                ids.has(ref.name)||!libraryPath(ref.source)||paths.has(ref.source))
                throw Error(tr('关联动作库的名称或来源无效或重复','Invalid or duplicate library name or source'))
            if('transfer' in ref&&!validTransfer(ref.transfer))
                throw Error(tr('跨模型动作库的位移、表情或骨骼映射无效','Invalid motion scale, expressions or joint mapping'))
            ids.add(ref.name)
            paths.add(ref.source)
        }
    }
    if(!array(clips,128))throw Error(tr('动作库需要 1 到 128 个片段','A library needs 1 to 128 clips'))
    const seen=new Set()
    for(const [i,c] of clips.entries()){
        if(!keys(c,['clip','name','loop','velocity','turn','playRate'])||!name(c.clip)||!name(label(c))||seen.has(label(c))||
            typeof (c.loop??true)!=='boolean'||!range(c.playRate??1,.1,4)||!range(c.turn??0,-1080,1080)||'velocity' in c&&
            (!Array.isArray(c.velocity)||c.velocity.length!==2||!c.velocity.every(n=>range(n,-1000,1000))))
            throw Error(`第 ${i+1} 个动作无效，请检查名称是否重复、速度和转向`)
        seen.add(label(c))
    }
    return data
}

/** Validate resolved asset identities as well as the authored strings. */
export function references(tab,data){
    const seen=new Set([tab.path])
    return (data.libraries||[]).map(ref=>{
        const path=libraryFile(tab,ref.source)
        if(seen.has(path))throw Error(tr('不能重复引用动作库或引用自身','Cannot link a library twice or to itself'))
        seen.add(path)
        return {name:ref.name,path,transfer:ref.transfer}
    })
}
export function companion(tab,data,path,text){
    const other=readMatch(text)
    if(other.libraries?.length)throw Error(tr('请关联独立的动作库 · ','Link a separate motion library · ')+path)
    const transfer=references(tab,data).find(item=>item.path===path)?.transfer
    const same=resolve({path},other.model)===resolve(tab,data.model)
    if(same&&(transfer||other.root!==data.root))
        throw Error(tr('同模型动作库需共用根节点，不能添加重定向 · ','Use the same root without retargeting for a shared model · ')+path)
    if(!same&&!transfer)throw Error(tr('跨模型动作库需要重定向 · ','Another model needs retargeting · ')+path)
    if(transfer&&Object.hasOwn(transfer.bones||{},data.root)&&transfer.bones[data.root]!==other.root)
        throw Error(tr('重定向根骨骼与动作库设置冲突 · ','Mismatched root mapping · ')+path)
    return other
}

export function encodeMatch(data){
    const source=JSON.stringify(data,null,2)+'\n'
    readMatch(source)
    return source
}

export function descendants(nodes,root){
    const children=new Map()
    for(const n of nodes){
        if(!children.has(n.parent))children.set(n.parent,[])
        children.get(n.parent).push(n)
    }
    const start=nodes.findIndex(n=>n.name===root)
    if(start<0)return []
    const queue=[...children.get(start)||[]]
    const indices=new Map(nodes.map((n,i)=>[n,i]))
    for(const item of queue)queue.push(...children.get(indices.get(item))||[])
    return queue.map(n=>n.name)
}

export function unique(rows){
    const seen=new Set(),repeated=new Set()
    for(const n of rows)if(name(n.name)){
        if(seen.has(n.name))repeated.add(n.name)
        seen.add(n.name)
    }
    return [...seen].filter(k=>!repeated.has(k))
}

function bind(model,result){
    const {nodes}=result.motion
    const names=unique(nodes),allowed=new Set(names)
    const animation=result.model.mesh.clips
    const clips=unique(animation).filter(k=>range(animation.find(c=>c.name===k).duration,.001,3600))
    if(!clips.length)throw Error(tr('此模型没有可采样的独立命名动画片段','No uniquely named animation clips available'))
    const total=Array(nodes.length).fill(0)
    for(const [i,n] of nodes.entries())if(allowed.has(n.name)){
        for(let j=nodes[i].parent;j>=0;j=nodes[j].parent)total[j]++
    }
    const best=nodes.reduce((top,n,i)=>allowed.has(n.name)&&total[i]>(total[top]||0)?i:top,-1)
    if(best<0)throw Error(tr('未找到带有下级关节的根骨骼','No root with child joints found'))
    const root=nodes[best].name
    const bones=descendants(nodes,root).filter(n=>allowed.has(n))
        .sort((a,b)=>Number(/hip|foot|hand|pelvis|ankle/i.test(b))-Number(/hip|foot|hand|pelvis|ankle/i.test(a)))
        .slice(0,5)
    return {version:1,model:base(model),root,bones,samples:[.2,.5,.85],clips:clips.slice(0,1).map(clip=>({clip}))}
}

export async function openMatch(model){
    const path=model.replace(/\.(glb|gltf)$/i,'.match.json')
    if(!file(path)){
        const motion=JSON.stringify({rig:{version:1,controls:[]}})
        const result=await api('model',{path:model,width:320,shape:'square',motion})
        const text=encodeMatch(bind(model,result))
        await createAsset({path,text,folder:false})
        await act.refresh()
    }
    await act.open(path,'visual')
}
