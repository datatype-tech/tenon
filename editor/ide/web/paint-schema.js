import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'

export const labels={
    uv:tr('UV 坐标','UVs'),tile:tr('平铺','Tile'),offset:tr('偏移','Offset'),rotate:tr('旋转','Rotation'),color:tr('颜色','Color'),value:tr('数值','Value'),
    checker:tr('棋盘','Checker'),noise:tr('噪声','Noise'),cells:tr('细胞','Cells'),wave:tr('波纹','Wave'),radial:tr('径向','Radial'),
    mix:tr('混合','Blend'),add:tr('相加','Add'),subtract:tr('相减','Subtract'),multiply:tr('相乘','Multiply'),min:tr('最小值','Minimum'),max:tr('最大值','Maximum'),
    invert:tr('反相','Invert'),clamp:tr('限定范围','Clamp'),fract:tr('小数部分','Fraction'),smooth:tr('平滑','Smooth'),power:tr('幂','Power'),
    red:tr('红通道','Red'),green:tr('绿通道','Green'),blue:tr('蓝通道','Blue'),compose:tr('合并 RGB','Combine RGB'),
    albedo:tr('基础色采样','Base color sample'),packed:tr('金属粗糙采样','Metallic roughness sample'),mask:tr('透明度采样','Opacity sample'),emissive:tr('自发光采样','Emission sample')
}
export const targets={color:tr('基础色','Base color'),metallic:tr('金属度','Metallic'),roughness:tr('粗糙度','Roughness'),emission:tr('自发光','Emission'),
    height:tr('高度 → 法线','Height → Normal'),occlusion:tr('环境遮蔽','Occlusion'),opacity:tr('不透明度','Opacity')}
export const groups=[
    [tr('输入','Input'),'color','value','uv'],[tr('坐标','Coordinates'),'tile','offset','rotate'],[tr('纹理','Texture'),'checker','noise','cells','wave','radial'],
    [tr('运算','Math'),'mix','add','subtract','multiply','min','max','invert','clamp','fract','smooth','power'],
    [tr('通道','Channels'),'red','green','blue','compose'],[tr('静态贴图','Static map'),'albedo','packed','mask','emissive']
]
export const sources={albedo:'albedo_map',packed:'metal_rough_map',mask:'albedo_map',emissive:'emissive_map'}
const maps={color:'albedo_map',opacity:'albedo_map',emission:'emissive_map',height:'normal_map',
    occlusion:'occlusion_map',metallic:'metal_rough_map',roughness:'metal_rough_map'}
const fields=['op','id','a','b','c','x','y','value']
export const sizes=[32,64,128,256,512]
export const patterns=['checker','noise','cells','wave','radial']
export const initial={value:.5,color:[.8,.38,.11],tile:2,offset:[.25,0,0],rotate:45,checker:6,
    noise:8,cells:5,wave:6,radial:1,power:2}
export const validName=id=>typeof id==='string'&&/^[a-zA-Z_]\w{0,63}$/.test(id)
const scalar=(v,limit=1024)=>Number.isFinite(v)&&Math.abs(v)<=limit
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
const tvt=path=>typeof path==='string'&&path.toLowerCase().endsWith('.tvt')
export function pins(op){
    if(op==='mix')return {a:tr('底色','Background'),b:tr('叠色','Overlay'),c:tr('权重','Weight')}
    if(op==='compose')return {a:'R',b:'G',c:'B'}
    if(['add','multiply','subtract','min','max'].includes(op))return {a:'A',b:'B'}
    if(['uv','color','value'].includes(op))return {}
    return {a:patterns.includes(op)||Object.hasOwn(sources,op)||['tile','offset','rotate'].includes(op)?'UV':tr('输入','Input')}
}
function parameter(op,v){
    if(op==='color'||op==='offset')return Array.isArray(v)&&v.length===3&&v.every(x=>scalar(x))
    if(patterns.includes(op))return Number.isInteger(v)&&v>=1&&v<=256
    if(op==='power')return scalar(v)&&v>=.01&&v<=32
    return scalar(v)
}

export function parseGraph(raw){
    return typeof raw==='string'?checkedJSON(raw,tr('材质图','Material graph')):raw
}

/** Return a stable evaluation order. Reject cycles even on disconnected branches. */
export function inspectGraph(g,props,editing=false){
    if(!object(g)||Object.keys(g).some(k=>!['size','nodes','outputs'].includes(k))||!sizes.includes(g.size))
        throw Error(tr('材质图尺寸应为 32 到 512 之间的 2 的幂','Graph size must be a power of two from 32 to 512'))
    if(!Array.isArray(g.nodes)||g.nodes.length<1||g.nodes.length>64)throw Error(tr('材质图需要 1 到 64 个节点','Use 1 to 64 material nodes'))
    const table=new Map(),order=[],seen=new Set(),path=new Set()
    for(const n of g.nodes){
        if(!object(n)||Object.keys(n).some(k=>!fields.includes(k))||!validName(n.id)||table.has(n.id))
            throw Error(tr('节点标识重复或字段无效','Duplicate ID or invalid field'))
        table.set(n.id,n)
        if(typeof n.op!=='string'||!Object.hasOwn(labels,n.op))throw Error(tr('未知运算 · ','Unknown operation · ')+n.id)
        for(const k of ['x','y'])if(Object.hasOwn(n,k)&&!scalar(n[k],100000))throw Error(tr('无效坐标 · ','Invalid coordinates · ')+n.id)
        const args=pins(n.op)
        for(const k of ['a','b','c']){
            if(k in args?!validName(n[k]):Object.hasOwn(n,k))throw Error(n.id+tr(' 的输入 ',' input ')+k+tr(' 无效',' is invalid'))
        }
        if(Object.hasOwn(initial,n.op)?!parameter(n.op,n.value):Object.hasOwn(n,'value'))
            throw Error(tr('节点参数无效 · ','Invalid node settings · ')+n.id)
        const map=sources[n.op]
        if(map&&(!props[map]||tvt(props[map])))throw Error(n.id+tr(' 需要静态贴图 ',' requires a static map ')+map)
    }
    function visit(id){
        if(seen.has(id))return
        if(path.has(id))throw Error(tr('连线会造成循环 · ','Cycle detected · ')+id)
        const n=table.get(id)
        if(!n)throw Error(tr('找不到输入节点 · ','Input node missing · ')+id)
        path.add(id)
        for(const k of Object.keys(pins(n.op)))visit(n[k])
        path.delete(id)
        seen.add(id)
        order.push(n)
    }
    if(!object(g.outputs)||!editing&&!Object.keys(g.outputs).length)throw Error(tr('请至少连接一个材质输出','Connect at least one material output'))
    for(const [k,name] of Object.entries(g.outputs)){
        if(!Object.hasOwn(targets,k)||!validName(name))throw Error(tr('无效的材质输出 · ','Invalid material output · ')+k)
        const slot=maps[k]
        if(tvt(props[slot])||props[slot]&&['height','occlusion'].includes(k))
            throw Error(targets[k]+tr(' 与已绑定的 ',' conflicts with ')+slot+tr(' 冲突',' already bound'))
        visit(name)
    }
    const used=new Set(seen)
    for(const id of table.keys())visit(id)
    return {order,table,used}
}

export function factor(props,key,fallback){
    if(Object.hasOwn(props,key))return props[key]
    if(!props.surface_graph?.outputs?.[key])return fallback
    return key==='color'||key==='emission'?[1,1,1]:1
}
