import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'

export const path='assets/tenon.graphics.json'
export const filters={off:tr('原色','Unfiltered'),convex:tr('凸透镜','Convex'),vignette:tr('暗角','Vignette'),mono:tr('黑白','Monochrome'),cinema:tr('电影','Cinema'),warm:tr('暖调','Warm'),cool:tr('冷调','Cool'),sepia:tr('褐色','Sepia')}
export const modes={auto:tr('自动','Auto'),off:tr('关闭','Off'),fxaa:'FXAA',taa:'TAA',ssaa2:'SSAA ×2',ssaa4:'SSAA ×4'}
export const policy={disabled:tr('禁用','Disabled'),available:tr('允许玩家开启','Player choice'),prefer:tr('优先使用','Prefer')}
export const srModels={default:tr('驱动默认','Driver default'),J:'J',K:'K',L:'L',M:'M'}
export const rrModels={default:tr('驱动默认','Driver default'),D:'D',E:'E',F:'F'}
export const dlssModes={quality:tr('质量','Quality'),balanced:tr('均衡','Balanced'),performance:tr('性能','Performance'),'ultra-performance':tr('超级性能','Ultra Performance'),dlaa:tr('DLAA · 原生','Native DLAA')}
export const presets=[
    ['Smartphone',tr('流畅','Fast'),{aa:'fxaa',rays:0,anisotropy:2,detail:3}],
    ['Monitor',tr('均衡','Balanced'),{aa:'taa',rays:0,anisotropy:4,detail:1.5}],
    ['Aperture',tr('原生','Native'),{aa:'taa',rays:-1,anisotropy:8,detail:1}],
    ['Camera',tr('精细','Fine'),{aa:'ssaa4',rays:-1,anisotropy:16,detail:0}]
]
const between=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max
const oneOf=(x,options)=>typeof x==='string'&&Object.hasOwn(options,x)
const schema={
    version:[v=>v===1,tr('只支持版本 1','Only version 1 is supported')],
    aa:[v=>oneOf(v,modes),tr('抗锯齿模式无效','Invalid anti-aliasing mode')],
    filter:[v=>oneOf(v,filters),tr('滤镜名称无效','Invalid filter')],
    strength:[v=>between(v,0,100),tr('强度须为 0 到 100 的整数','Strength must be an integer from 0 to 100')],
    filmic:[v=>typeof v==='boolean',tr('电影色调映射应为布尔值','Filmic tone mapping must be a boolean')],
    anisotropy:[v=>[1,2,4,8,16].includes(v),tr('各向异性过滤须为 1、2、4、8 或 16','Anisotropy must be 1, 2, 4, 8 or 16')],
    detail:[v=>Number.isFinite(v)&&v>=0&&v<=64,tr('几何误差须为 0 到 64 像素','Geometry error must be 0 to 64 pixels')],
    width:[v=>v===0||between(v,320,3840)&&v%16===0,tr('宽度须为 0 或 320 到 3840 间的 16 倍数','Width must be 0 or a multiple of 16 from 320 to 3840')],
    rays:[v=>v===-1||v===0||between(v,96,3840),tr('光追宽度须为 -1、0 或 96 到 3840 的整数','Ray width must be -1, 0 or an integer from 96 to 3840')],
    dlss_model:[v=>oneOf(v,srModels),tr('超分模型提示无效','Invalid super resolution model hint')],
    rr_model:[v=>oneOf(v,rrModels),tr('光线重建模型提示无效','Invalid ray reconstruction model hint')],
    dlss_mode:[v=>oneOf(v,dlssModes),tr('DLSS 档位无效','Invalid DLSS mode')],
    ray_reconstruction:[v=>typeof v==='boolean',tr('光线重建应为布尔值','Ray reconstruction must be a boolean')],
    reflex:[v=>['auto','off','on','boost'].includes(v),tr('低延迟模式无效','Invalid latency mode')],
    frame_generation:[v=>v==='auto'||v===0||between(v,2,6),tr('帧生成须为 auto、0 或 2 到 6 的整数','Use auto, 0 or an integer from 2 to 6 for frame generation')],
    dlss_target:[v=>v===0||between(v,30,1000),tr('真实渲染目标须为 0 或 30 到 1000 的整数','Render target must be 0 or an integer from 30 to 1000')],
    frame_target:[v=>v===0||between(v,30,1000),tr('目标帧率须为 0 或 30 到 1000 的整数','Frame rate must be 0 or an integer from 30 to 1000')],
    dlss:[v=>oneOf(v,policy),tr('DLSS 请选择 disabled、available 或 prefer','DLSS must be disabled, available or prefer')]
}
export function parseGraphics(text){
    if(new TextEncoder().encode(text).length>8192)throw Error(tr('画质设置不得超过 8 KiB','Graphics settings are limited to 8 KiB'))
    const data=checkedJSON(text,tr('画质设置','Graphics'))
    if(!data||typeof data!=='object'||Array.isArray(data)||!Object.hasOwn(data,'version'))throw Error(tr('画质设置需要 version 字段','The version field is required'))
    for(const [key,value] of Object.entries(data)){
        const field=Object.hasOwn(schema,key)&&schema[key]
        if(!field||!field[0](value))throw Object.assign(Error((field?field[1]:tr('未知画质字段','Unknown graphics field'))+' · '+key),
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
