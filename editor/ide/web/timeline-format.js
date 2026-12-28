import {checkedJSON} from './json-data.js'

export const tracks={
    camera:['镜头','Camera'],tracking:['跟拍','Focus'],shake:['震动','Activity'],objects:['物体','Box'],
    clips:['动作','Play'],face:['表情','Sparkles'],look:['调色','SlidersHorizontal'],properties:['属性','Sun'],
    captions:['字幕','Type'],speech:['语音','AudioLines'],markers:['事件','Tag']
}
export const grades={exposure:['曝光',-12,12,0],contrast:['对比度',.25,2,1],saturation:['饱和度',0,3,1],
    temperature:['色温',-1,1,0],vignette:['暗角',0,1,0],bloom:['辉光',0,2,0],hour:['太阳时',0,240,12],fog:['雾密度',0,1,0]}
export const channels={color:['颜色',0,1],emission:['自发光',0,1e4],light:['光照',0,1e6],
    roughness:['粗糙度'],metallic:['金属度'],transmission:['透射'],opacity:['不透明度']}
export const round=x=>Math.round(x*1e7)/1e7
export const sections=new Set(['objects','look','properties'])
export const instant=new Set(['objects','look','properties','camera'])
const map={tracking:[1,2],shake:[0,1],captions:[0,1],face:[1,2,3]}
export const times=kind=>map[kind]||[0]
export const first=kind=>times(kind)[0]
export const startOf=(lane,index)=>lane.kind==='clips'?
    lane.rows.slice(0,index).reduce((s,r)=>round(s+r[1]),0):lane.rows[index][first(lane.kind)]
export function spanOf(kind,r){
    const ids=times(kind)
    return kind==='clips'?r[1]:round(r[ids.at(-1)]-r[ids[0]])
}
export const stamp=(s,fps)=>{
    const f=Math.round(s*fps),pad=x=>String(x).padStart(2,'0')
    return [Math.floor(f/fps/60),Math.floor(f/fps)%60,f%fps].map(pad).join(':')
}
export function lanes(g){
    const out=[]
    for(const [kind,[name,icon]] of Object.entries(tracks)){
        const rows=g[kind]||[]
        if(sections.has(kind)){
            rows.forEach((a,i)=>{
                const channel=kind==='objects'?null:a[kind==='look'?0:1]
                const who=kind==='look'?null:a[0]
                const what=(kind==='look'?grades:channels)[channel]?.[0]
                const title=[who,what].filter(Boolean).join(' · ')||name
                out.push({id:kind+'/'+i,kind,i,who,channel,rows:a.at(-1),title,icon})
            })
        }else if(rows.length||kind==='camera')out.push({id:kind,kind,rows,title:name,icon})
    }
    return out
}
export const handles=[.28,.05,.55,1]
export const choice=[['linear','线性'],['smooth','缓入缓出'],['cubic','三次'],['bezier','贝塞尔'],['step','跳变']]
const modes=[['aim','朝向'],['focus','焦点'],['both','朝向与焦点'],['follow','跟随']]
const when=['时间','time'],begin=['开始','time'],end=['结束','time'],fade=['渐变秒数','number',0]
const rows={
    camera:[when,['位置','vec'],['目标','vec'],['视场角','number',.0001,178.9999],['对焦距离','number',0],
        ['光圈半径','number',0],['切镜','bool'],['横滚角','number',-36000,36000]],
    tracking:[['目标','node'],begin,end,fade,['局部锚点','vec',-1e8,1e8],['权重','number',.000001,1],['模式',modes]],
    shake:[begin,end,['频率 Hz','number',.000001,60],['平移','number',0,10],['角度','number',0,30],fade],
    objects:[when,['位置','vec',-1e8,1e8],['旋转','vec',-1e6,1e6],['缩放','vec',.000001,1e5],['可见','bool'],['跳变','bool']],
    clips:[['动画片段','animation'],['占用秒数','number',.000001],['播放倍率','number',.000001,100],fade,['片内循环','bool']],
    face:[['形态名','text'],begin,['峰值','time'],end,['强度','number',0,1]],
    captions:[begin,end,['英文','text'],['中文','text']],
    speech:[begin,['音频','sound'],['口型','number',0,1],['音量','number',0,4]],
    markers:[when,['事件名','text']]
}
export function fields({kind,channel}){
    if(rows[kind])return rows[kind]
    const [label,lo,hi]=(kind==='look'?grades:channels)[channel]
    return [when,[label,kind==='properties'&&hi?'vec':'number',lo??0,hi??1],['插值',choice]]
}
function ensure(ok,msg){
    if(!ok)throw Error(msg)
}
const list=a=>Array.isArray(a)&&a.length<=4096
const text=s=>typeof s==='string'&&s!==''&&new TextEncoder().encode(s).length<=4096
function valid(v,[,type,lo,hi],duration){
    if(Array.isArray(type))return type.some(([key])=>key===v)
    if(type==='bool')return typeof v==='boolean'
    if(type==='sound')return text(v)&&new TextEncoder().encode(v).length<=1024&&/\.(wav|ogg)$/i.test(v)&&
        !/[\\:\x00-\x1f]/.test(v)&&v.split('/').every(c=>c&&c!=='.'&&c!=='..')
    if(type==='time')return Number.isFinite(v)&&v>=0&&v<=duration
    const range=x=>Number.isFinite(x)&&(lo===undefined||x>=lo)&&(hi===undefined||x<=hi)
    if(type==='vec')return Array.isArray(v)&&v.length===3&&v.every(range)
    if(type==='number')return range(v)
    return text(v)
}
export function validate(g){
    ensure(g?.version===1&&Number.isFinite(g.duration)&&g.duration>0&&g.duration<=86400,'请检查版本号和时长')
    const {duration}=g
    ensure(!('bars' in g)||typeof g.bars==='boolean','宽银幕设置无效')
    ensure(!('fade' in g)||(Number.isFinite(g.fade)&&g.fade>=0&&g.fade<=duration/2),'淡入淡出不能超过总时长的一半')
    for(const [k,rows] of Object.entries(g)){
        if(['version','duration','fade','bars'].includes(k))continue
        ensure(Object.hasOwn(tracks,k)&&list(rows),'未知轨道或长度超限 · '+k)
        if(!sections.has(k))continue
        const seen=new Set()
        for(const r of rows){
            const col=k==='properties'?2:1
            ensure(Array.isArray(r)&&r.length===col+1&&r.slice(0,col).every(text)&&list(r[col])&&r[col].length,'无效轨道 · '+k)
            const id=JSON.stringify(r.slice(0,col))
            ensure(!seen.has(id),'重复轨道 · '+id);seen.add(id)
            if(k!=='objects')ensure(Object.hasOwn(k==='look'?grades:channels,r[col-1]),'未知通道 · '+id)
        }
    }
    if(g.tracking?.length||g.shake?.length)ensure(g.camera?.length,'跟拍和震动需要镜头关键帧')
    ensure(!(g.shake?.length>128||g.tracking?.length>1024||g.objects?.length>1024),'轨道数量超限')
    for(const lane of lanes(g)){
        const {kind,rows,title}=lane
        const spec=fields(lane)
        let last=-1,stop=0
        for(const [i,r] of rows.entries()){
            const name=title+' · 第 '+(i+1)+' 项'
            ensure(Array.isArray(r),name+' 需要关键帧数组')
            const bezier=(kind==='look'||kind==='properties')&&r[2]==='bezier'
            ensure(spec.length+(bezier?1:0)===r.length||kind==='camera'&&r.length===7,name+' 结构有误')
            if(bezier)ensure(Array.isArray(r[3])&&r[3].length===4&&r[3].every(v=>Number.isFinite(v)&&v>=0&&v<=1),
                name+' 贝塞尔控制点需要四个 0 到 1 的数值')
            r.slice(0,spec.length).forEach((v,j)=>ensure(valid(v,spec[j],duration),name+' 请检查'+spec[j][0]))
            if(kind==='clips'){
                ensure(r[3]<=r[1],name+' 渐变超出片段')
                stop+=r[1];continue
            }
            const t=r[first(kind)],len=spanOf(kind,r)
            if(sections.has(kind)&&i===0)ensure(t===0,name+' 必须从 0 秒开始')
            if(instant.has(kind))ensure(t>last,name+' 关键帧时间必须递增')
            if(['captions','tracking'].includes(kind))ensure(t>=stop,name+' 片段不能重叠')
            if(['speech','markers'].includes(kind))ensure(t>=last&&t<duration,name+' 需按时间排序并早于结尾')
            if(times(kind).length>1)ensure(len>0,name+' 结束时间应晚于开始')
            if(kind==='shake')ensure(r[5]>0,name+' 震动需要正数渐变')
            if(kind==='tracking'||kind==='shake')ensure((kind==='tracking'?r[3]:r[5])*2<=len,name+' 渐变超过半段')
            if(kind==='face')ensure(r[1]<r[2]&&r[2]<r[3],name+' 峰值需在起止时间之间')
            if(kind==='camera')ensure(Math.hypot(r[1][0]-r[2][0],r[1][2]-r[2][2])>1e-5,name+' 镜头不能垂直对准目标')
            last=t;stop=round(t+len)
        }
        if(kind==='clips')ensure(Math.abs(stop-duration)<=1e-6,'动作片段总长度应等于影片时长')
    }
    return g
}
export const decode=text=>validate(checkedJSON(text,'时间轴'))
export function encode(g){
    const lines=Object.entries(g).map(([k,v])=>{
        const value=Array.isArray(v)&&v.length?'[\n    '+v.map(r=>JSON.stringify(r)).join(',\n    ')+'\n  ]':JSON.stringify(v)
        return '  '+JSON.stringify(k)+': '+value
    })
    return '{\n'+lines.join(',\n')+'\n}\n'
}
