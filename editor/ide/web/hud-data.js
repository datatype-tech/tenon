import {tr as uiText} from './project-language.js'
import {checkedJSON} from './json-data.js'

export const path='assets/tenon.hud.json'
export const widgets={box:['Square',uiText('面板','Panel')],text:['Type',uiText('文字','Text')],meter:['Gauge',uiText('进度条','Progress bar')],image:['Image',uiText('图片','Image')],
    button:['MousePointer2',uiText('按钮','Button')]}
export const anchors={tl:uiText('左上','Top left'),tc:uiText('上中','Top center'),tr:uiText('右上','Top right'),cl:uiText('左中','Center left'),cc:uiText('正中','Center'),cr:uiText('右中','Center right'),bl:uiText('左下','Bottom left'),bc:uiText('下中','Bottom center'),br:uiText('右下','Bottom right')}
export const actions={jump:uiText('跳跃','Jump'),fire:uiText('攻击','Attack'),dash:uiText('冲刺','Dash'),guard:uiText('防御','Guard'),start:uiText('开始','Start'),pause:uiText('暂停','Pause'),reset:uiText('重置','Reset'),mute:uiText('静音','Mute')}
export const screens={'16:9':[480,270],'21:9':[630,270],'4:3':[410,307.5],'9:16':[410,410*16/9],'1:1':[410,410]}
const encoder=new TextEncoder()
function check(value,msg){if(!value)throw Error(msg)}
const own=(obj,key)=>Object.hasOwn(obj,key)
const string=(t,empty=true)=>typeof t==='string'&&(empty||t!=='')&&!/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(t)&&
    encoder.encode(t).length<=512
function resource(t,font){
    return string(t,false)&&!/[\\:]/.test(t)&&!t.split('/').some(k=>!k||k==='.'||k==='..')&&
        (font?/\.(ttf|otf)$/i:/\.(png|jpe?g)$/i).test(t)
}
function keys(doc,extra,info){
    const fields=extra.split(' ')
    for(const k of Object.keys(doc))check(fields.includes(k),info+uiText(' 包含未知字段 ',' contains unknown field ')+k)
}
function unit(w,seen){
    check(w&&typeof w==='object'&&!Array.isArray(w),uiText('需要控件对象','Expected a widget object'))
    const id=w.id
    check(typeof id==='string'&&/^[A-Za-z_]\w{0,63}$/.test(id),uiText('ID 使用 1 至 64 位数字、字母、下划线，首位不能是数字','Use 1–64 letters, digits or underscores. Do not start with a digit.'))
    check(!seen.has(id),uiText('控件 ID 重复 · ','Duplicate widget ID · ')+id)
    seen.add(id)
    const k=w.type
    check(typeof k==='string'&&own(widgets,k),uiText('未知控件类型','Unknown widget type'))
    let fields='id type anchor x y w h color opacity hidden locked'
    if(['box','meter','button'].includes(k))fields+=' radius'
    if(['text','button'].includes(k))fields+=' text en size align'
    if(k==='meter')fields+=' value track'
    if(k==='button')fields+=' action track tab'
    if(k==='image')fields+=' src fit'
    keys(w,fields,id)
    function range(key,min,max,required=false){
        if(!own(w,key)&&!required)return
        const v=w[key]
        check(Number.isFinite(v)&&v>=min&&v<=max,key+uiText(' 范围 ',' range ')+min+uiText(' 至 ',' to ')+max)
    }
    function one(key,allowed){
        if(own(w,key))check(typeof w[key]==='string'&&allowed.includes(w[key]),key+uiText(' 不能是 ',' cannot be ')+String(w[key]))
    }
    one('anchor',Object.keys(anchors));one('action',Object.keys(actions))
    if(own(w,'tab'))check(Number.isInteger(w.tab)&&w.tab>=-1&&w.tab<=64,uiText('导航顺序为 -1 至 64 的整数','Navigation order must be an integer from -1 to 64'))
    one('align',['left','center','right']);one('fit',['contain','stretch'])
    range('x',-4096,4096);range('y',-4096,4096)
    range('w',1,4096,true);range('h',1,4096,true)
    range('opacity',0,1);range('radius',0,2048);range('size',2,64);range('value',0,1)
    for(const key of ['color','track'])if(own(w,key))
        check(typeof w[key]==='string'&&/^#[a-fA-F0-9]{6}$/.test(w[key]),key+uiText(' 需为 #RRGGBB',' must be #RRGGBB'))
    for(const key of ['hidden','locked'])if(own(w,key))check(typeof w[key]==='boolean',key+uiText(' 需要布尔值',' must be a boolean'))
    for(const key of ['text','en'])if(own(w,key))check(string(w[key]),key+uiText(' 使用单行文本且不超过 512 字节',' must use one line of up to 512 bytes'))
    if(k==='image')check(resource(w.src,false),uiText('图片要使用 assets 下的 PNG 或 JPEG 相对路径','Use a relative path to a PNG or JPEG under assets'))
}
export function validate(doc){
    check(doc&&doc.version===1,uiText('界面文档需要 version 1','UI documents require version 1'))
    keys(doc,'version widgets latin han',uiText('界面','UI'))
    for(const face of ['latin','han'])if(own(doc,face)&&doc[face]!=='')
        check(resource(doc[face],true),uiText('字体要使用 assets 下的 TTF 或 OTF 相对路径','Use a relative path to a TTF or OTF under assets'))
    check(Array.isArray(doc.widgets)&&doc.widgets.length<=64,uiText('控件列表最多 64 项','Up to 64 widgets'))
    const ids=new Set()
    for(const [i,w] of doc.widgets.entries()){
        try{unit(w,ids)}catch(e){throw Object.assign(Error(uiText('控件 ','Widget ')+(i+1)+' · '+e.message),{widget:i})}
    }
    return doc
}
function size(text){
    check(encoder.encode(text).length<=131072,uiText('界面文件不得超过 128 KiB','UI files are limited to 128 KiB'))
    return text
}
export const encode=doc=>size(JSON.stringify(validate(doc),null,2)+'\n')
export function parseHud(text){
    const doc=checkedJSON(size(text),uiText('界面','UI'))
    try{return validate(doc)}
    catch(e){
        if(Number.isInteger(e.widget))e.offset=[...text.matchAll(/"(?:\\.|[^"\\])*?"|(\{)/g)]
            .filter(m=>m[1])[e.widget+1]?.index
        throw e
    }
}
export const position=(w,[width,height])=>{
    const i=Object.keys(anchors).indexOf(w.anchor||'tl')
    return {x:(w.x||0)+(i%3)*.5*(width-w.w),y:(w.y||0)+Math.floor(i/3)*.5*(height-w.h)}
}
export const rounded=n=>Math.round(n*100)/100
export function at(w,screen,x,y){
    const origin=position({...w,x:0,y:0},screen)
    w.x=rounded(x-origin.x);w.y=rounded(y-origin.y)
    return w
}
export function reanchor(w,screen,anchor){
    const {x,y}=position(w,screen)
    w.anchor=anchor
    return at(w,screen,x,y)
}
export function unique(doc,type){
    const names=new Set(doc.widgets.map(w=>w.id))
    const name=type.replace(/_?\d+$/,'').slice(0,58)||'Item'
    for(let i=1;;i++)if(!names.has(name+i))return name+i
}
export function create(type,src){
    const w={type,anchor:'cc',x:0,y:0,w:100,h:25}
    if(type==='box')Object.assign(w,{color:'#18202d',opacity:.9,radius:4,w:132,h:62})
    if(type==='text')Object.assign(w,{text:'玩家',en:'Player',size:11,align:'center'})
    if(type==='button')Object.assign(w,{text:'跳跃',en:'Jump',size:10,track:'#c4563e',radius:4,w:64,action:'jump'})
    if(type==='meter')Object.assign(w,{h:6,value:.72,color:'#72e0c0',radius:2})
    if(type==='image')Object.assign(w,{src,w:48,h:48})
    return w
}
export function preset(name){
    const doc={version:1,widgets:[]}
    const add=(id,type,anchor,x,y,w,h,opts)=>doc.widgets.push({id,type,anchor,x,y,w,h,...opts})
    if(name==='station'){
        add('Plate','box','tl',14,40,123,36,{color:'#141b21',opacity:.9,radius:3})
        add('Signal','box','tl',21,48,2,12,{color:'#ecc078',radius:1})
        add('Sector','text','tl',28,46,70,15,{text:'前哨站 04',en:'Outpost 04',size:9})
        add('Charge','text','tl',98,46,31,15,{text:'78%',size:8,align:'right',color:'#a8f6d4'})
        add('Power','meter','tl',21,65,108,4,{value:.78,track:'#455159',color:'#87dfbf',radius:1})
        add('Jump','button','br',-14,-45,58,23,{text:'跳跃',en:'Jump',size:9,track:'#91503a',radius:4,action:'jump'})
    }else if(name==='title'){
        add('Dim','box','cc',0,0,4096,4096,{color:'#0b121e',opacity:.53,locked:true})
        add('Title','text','cc',0,-26,335,42,{text:'远  行',en:'V O Y A G E',size:28,align:'center'})
        add('Line','box','cc',0,8,58,1,{color:'#e9c394'})
        add('Start','button','cc',0,46,93,26,{text:'启程',en:'Start',track:'#e9c394',size:10,color:'#19202a',
            action:'start',radius:2})
    }
    return doc
}
