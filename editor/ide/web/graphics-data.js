import {checkedJSON} from './json-data.js'

export const path='assets/tenon.graphics.json'
export const filters={off:'原色',convex:'凸透镜',vignette:'暗角',mono:'黑白',cinema:'电影',warm:'暖调',cool:'冷调',sepia:'褐色'}
export const modes={auto:'自动',off:'关闭',fxaa:'FXAA',taa:'TAA',ssaa2:'SSAA ×2',ssaa4:'SSAA ×4'}
export const policy={disabled:'禁用',available:'允许玩家开启',prefer:'优先使用'}
export const presets=[
    ['Smartphone','流畅',{aa:'fxaa',rays:0,anisotropy:2,detail:3}],
    ['Monitor','均衡',{aa:'taa',rays:0,anisotropy:4,detail:1.5}],
    ['Aperture','原生',{aa:'taa',rays:-1,anisotropy:8,detail:1}],
    ['Camera','精细',{aa:'ssaa4',rays:-1,anisotropy:16,detail:0}]
]
const between=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max
const oneOf=(x,options)=>typeof x==='string'&&Object.hasOwn(options,x)
const schema={
    version:[v=>v===1,'只支持版本 1'],
    aa:[v=>oneOf(v,modes),'抗锯齿模式无效'],
    filter:[v=>oneOf(v,filters),'滤镜名称无效'],
    strength:[v=>between(v,0,100),'强度须为 0 到 100 的整数'],
    filmic:[v=>typeof v==='boolean','电影色调映射应为布尔值'],
    anisotropy:[v=>[1,2,4,8,16].includes(v),'各向异性过滤须为 1、2、4、8 或 16'],
    detail:[v=>Number.isFinite(v)&&v>=0&&v<=64,'几何误差须为 0 到 64 像素'],
    width:[v=>v===0||between(v,320,3840)&&v%16===0,'宽度须为 0 或 320 到 3840 间的 16 倍数'],
    rays:[v=>v===-1||v===0||between(v,96,3840),'光追宽度须为 -1、0 或 96 到 3840 的整数'],
    dlss:[v=>oneOf(v,policy),'DLSS 请选择 disabled、available 或 prefer']
}
export function parseGraphics(text){
    if(new TextEncoder().encode(text).length>8192)throw Error('画质设置不得超过 8 KiB')
    const data=checkedJSON(text,'画质设置')
    if(!data||typeof data!=='object'||Array.isArray(data)||!Object.hasOwn(data,'version'))throw Error('画质设置需要 version 字段')
    for(const [key,value] of Object.entries(data)){
        const field=Object.hasOwn(schema,key)&&schema[key]
        if(!field||!field[0](value))throw Object.assign(Error((field?field[1]:'未知画质字段')+' · '+key),
            {offset:Math.max(0,text.indexOf(JSON.stringify(key)))})
    }
    return data
}
export function encodeGraphics(doc){
    const text=JSON.stringify(doc,null,2)+'\n'
    parseGraphics(text)
    return text
}
export function applyGraphics(doc,patch){
    const out={...doc}
    for(const [key,value] of Object.entries(patch)){
        if(value===undefined)delete out[key]
        else out[key]=value
    }
    return encodeGraphics(out)
}
