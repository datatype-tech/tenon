import {tr} from './project-language.js'
import {compileFilter} from './land-filter.js'
import {checkedJSON} from './json-data.js'
import {traceTrails} from './land-trails.js'

export const terrainExt='.terrain.json'
export const styles={tree:tr('林木','Trees'),rock:tr('岩石','Rocks'),column:tr('圆柱','Cylinder'),box:tr('立方体','Cube'),model:tr('模型','Model')}
export const defaults={version:1,cells:64,span:32,base:0,relief:8,pages:128,detail:.25}
export const palette={ground:[.16,.29,.09],stone:[.24,.22,.2],path:[.58,.37,.18],brush:[.31,.16,.055],start:24,end:48}
export const water={color:[.021,.225,.317],tint:[.043,.41,.47],roughness:.19,metallic:.26}
export const trail={mode:'grade',width:1,feather:.5,closed:false}
export const layer={style:'rock',collider:'none',seed:1,count:32,spacing:1,low:-20000,high:20000,slope:45,
    size:[1,1,1],align:false,variation:.25,color:[.3,.4,.25]}

function check(ok,label){
    if(!ok)throw Error(tr('地形数据无效 · ','Invalid terrain data · ')+label)
}
function object(row,keys,label){
    check(row&&typeof row==='object'&&!Array.isArray(row),label)
    for(const key of Object.keys(row))check(keys.includes(key),label+tr(' · 未知字段 ',' · Unknown field ')+key)
}
function range(x,min,max,name,whole=false){
    check(Number.isFinite(x)&&x>=min&&x<=max&&(!whole||Number.isInteger(x)),name)
}
function triple(v,name){
    check(Array.isArray(v)&&v.length===3&&v.every(Number.isFinite),name)
}
function lines(d,key,digits){
    const rows=d[key],n=d.cells+1
    if(rows===undefined)return
    check(Array.isArray(rows)&&rows.length===n&&rows.every(s=>
        typeof s==='string'&&s.length===n*digits&&/^[a-f0-9]+$/i.test(s)),key+tr(' · 要求 ',' · expected ')+n+tr(' 行十六进制',' hex rows'))
}
/** Normalize up to three named PBR layers. Omitted masks mean zero coverage. */
function materials(p,cells){
    if(p.layers===undefined)return
    check(Array.isArray(p.layers)&&p.layers.length<=3,tr('最多 3 个地表材质层','Up to 3 surface layers'))
    const names=new Set()
    for(const [i,layer] of p.layers.entries()){
        const label=tr('材质层 ','Surface layer ')+(i+1)
        object(layer,['name','color','roughness','metallic','opacity','visible','mask'],label)
        const item=p.layers[i]={roughness:.7,metallic:0,opacity:1,visible:true,...layer}
        const name=item.name
        check(typeof name==='string'&&name.length&&new TextEncoder().encode(name).length<=64&&
            ![...name].some(c=>c.charCodeAt(0)<32)&&!names.has(name),label+tr(' · 请输入唯一名称',' · enter a unique name'))
        names.add(name)
        triple(item.color,label)
        check(typeof item.visible==='boolean',label+tr(' · 可见',' · visible'))
        for(const value of [...item.color,item.roughness,item.metallic,item.opacity])range(value,0,1,label)
        lines({cells,mask:item.mask},'mask',2)
    }
}
function paths(d){
    const rows=d.trails
    check(Array.isArray(rows)&&rows.length<=8,tr('最多 8 条路径','Up to 8 paths'))
    rows.forEach((raw,i)=>{
        const key=tr('路径 ','Path ')+(i+1)
        object(raw,[...Object.keys(trail),'points'],key)
        const t=rows[i]={...trail,...raw}
        check(['grade','clear'].includes(t.mode)&&typeof t.closed==='boolean',key)
        range(t.width,Number.MIN_VALUE,d.span,key+tr(' · 宽度',' · width'))
        range(t.feather,0,d.span,key+tr(' · 羽化',' · feather'))
        check(Array.isArray(t.points)&&t.points.length>=(t.closed?3:2)&&t.points.length<=32,key+tr(' · 控制点数',' · control point count'))
        for(const p of t.points){
            triple(p,key)
            check(Math.max(Math.abs(p[0]),Math.abs(p[2]))<=d.span*.5&&
                Math.abs(p[1]-d.base)<=d.relief,key+tr(' · 控制点越界',' · control point out of range'))
        }
    })
    traceTrails(d)
}
function layers(d){
    const names=new Set(),items=d.scatter
    check(Array.isArray(items)&&items.length<=16,tr('最多 16 个散布层','Up to 16 scatter layers'))
    let total=0
    items.forEach((raw,i)=>{
        const k=tr('散布层 ','Scatter layer ')+(i+1)
        object(raw,[...Object.keys(layer),'name','src','filter'],k)
        const a=items[i]={...structuredClone(layer),...raw}
        check(typeof a.name==='string'&&/^[A-Za-z_]\w{0,47}$/.test(a.name)&&!names.has(a.name),k+tr(' · 名称无效或重复',' · invalid or duplicate name'))
        names.add(a.name)
        if(a.filter!==undefined)compileFilter(a.filter,d)
        check(Object.hasOwn(styles,a.style)&&typeof a.style==='string'&&typeof a.align==='boolean',k)
        check(['none','box','sphere'].includes(a.collider)||(a.collider==='trunk'&&a.style==='tree'),k+tr(' · 碰撞体无效',' · invalid collider'))
        if(a.style==='model'){
            const name=a.src
            check(typeof name==='string'&&!/[:\\\x00-\x1f]/.test(name)&&/\.(glb|gltf)$/.test(name)&&
                !name.split('/').some(x=>!x||x==='.')&&new TextEncoder().encode(name).length<=1024,k+tr(' · 模型路径',' · model path'))
        }else check(a.src===undefined||a.src==='',k+tr(' · 非模型层不能引用模型',' · only model layers can use a model'))
        range(a.seed,1,2147483646,k+tr(' · 种子',' · seed'),true)
        range(a.count,0,512,k+tr(' · 数量',' · count'),true)
        range(a.spacing,0,d.span,k+tr(' · 间距',' · spacing'))
        range(a.low,-20000,20000,k+tr(' · 最低点',' · minimum height'))
        range(a.high,a.low,20000,k+tr(' · 最高点',' · maximum height'))
        range(a.slope,0,90,k+tr(' · 坡度',' · slope'))
        range(a.variation,0,.95,k+tr(' · 缩放变化',' · scale variation'))
        triple(a.size,k)
        triple(a.color,k)
        for(const n of a.size)range(n,.001,1000,k+tr(' · 尺寸',' · size'))
        for(const n of a.color)range(n,0,1,k+tr(' · 颜色',' · color'))
        total+=a.count
    })
    check(total<=512,tr('散布总量不能超过 512','Use at most 512 scatter instances'))
}

/** Normalize optional fields only after rejecting unknown or duplicate keys. */
export function readTerrain(text){
    const raw=checkedJSON(text,tr('地形','Terrain'))
    object(raw,[...Object.keys(defaults),'heights','density','paint','surface','water','trails','scatter'],tr('资产','Asset'))
    check(raw.version===1,tr('需要版本 1','Version 1 required'))
    const d={...defaults,trails:[],scatter:[],...raw}
    check([8,16,32,64,128,256].includes(d.cells),tr('网格边长应为 8 到 256 的 2 的幂','Grid size must be a power of two from 8 to 256'))
    range(d.span,.1,10000,tr('跨度','Span'))
    range(d.base,-10000,10000,tr('基准高度','Base height'))
    range(d.relief,.001,10000,tr('高度范围','Height range'))
    range(d.pages,1,2048,tr('页数','Pages'),true)
    range(d.detail,Number.MIN_VALUE,64,tr('细节阈值','Detail threshold'))
    lines(d,'heights',4)
    lines(d,'density',2)
    lines(d,'paint',2)
    if(d.surface!==undefined){
        object(d.surface,[...Object.keys(palette),'layers'],tr('地表','Surface'))
        const p=d.surface={...structuredClone(palette),...d.surface}
        materials(p,d.cells)
        range(p.start,0,89.99,tr('坡面起点','Slope start'))
        range(p.end,p.start+.01,90,tr('坡面终点','Slope end'))
        for(const key of ['ground','stone','path','brush']){
            triple(p[key],tr('地表 · ','Surface · ')+key)
            for(const v of p[key])range(v,0,1,tr('地表 · ','Surface · ')+key)
        }
    }else check(d.paint===undefined,tr('绘制颜色需要地表设置','Painting requires a surface'))
    if(d.water!==undefined){
        object(d.water,[...Object.keys(water),'extent','height'],tr('水面','Water'))
        const w=d.water={...structuredClone(water),height:d.base,extent:d.span,...d.water}
        range(w.height,d.base-d.relief,d.base+d.relief,tr('水位','Water level'))
        range(w.extent,d.span,1e5,tr('水域跨度','Water span'))
        for(const k of ['color','tint']){
            triple(w[k],tr('水面 · ','Water · ')+k)
            for(const n of w[k])range(n,0,1,tr('水面 · ','Water · ')+k)
        }
        for(const k of ['metallic','roughness'])range(w[k],0,1,tr('水面 · ','Water · ')+k)
    }
    paths(d)
    layers(d)
    return d
}

/** Keep each layer or trail on one line. Group long grids into small row blocks. */
export function encodeTerrain(data){
    const lines=[]
    for(const [key,value] of Object.entries(data)){
        if(value===undefined)continue
        let text=JSON.stringify(value)
        if(Array.isArray(value)&&value.length){
            const rows=[],stride=['heights','density','paint'].includes(key)?6:1
            for(let i=0;i<value.length;i+=stride)rows.push(value.slice(i,i+stride).map(s=>JSON.stringify(s)).join(','))
            text='[\n    '+rows.join(',\n    ')+'\n  ]'
        }
        lines.push('  '+JSON.stringify(key)+': '+text)
    }
    const text='{\n'+lines.join(',\n')+'\n}\n'
    readTerrain(text)
    return text
}
