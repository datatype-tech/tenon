import {tr} from './project-language.js'
import {propertySpecs,propertySpec,vectorTrack,reserveChannel} from './timeline-properties.js'
import {collections,members} from './timeline-collections.js'
import {checkProcessors} from './processor-types.js'
import {checkedJSON} from './json-data.js'

export const tracks={
    camera:[tr('镜头','Camera'),'Camera'],tracking:[tr('跟拍','Tracking'),'Focus'],shake:[tr('震动','Shake'),'Activity'],objects:[tr('物体','Object'),'Box'],
    clips:[tr('动作','Animation'),'Play'],face:[tr('表情','Expression'),'Sparkles'],look:[tr('调色','Grading'),'SlidersHorizontal'],properties:[tr('属性','Properties'),'Sun'],
    captions:[tr('字幕','Captions'),'Type'],speech:[tr('语音','Speech'),'AudioLines'],music:[tr('音乐','Music'),'AudioLines'],
    effects:[tr('音效','Effects'),'AudioLines'],ambience:[tr('环境声','Ambience'),'AudioLines'],mix:[tr('混音自动化','Mix automation'),'SlidersHorizontal'],
    markers:[tr('事件','Event'),'Tag'],variants:[tr('切换材质','Switch material'),'Layers']
}
export const buses={master:[tr('主音量','Master volume'),0,1],dialogue:[tr('对白','Dialogue'),0,1],music:[tr('音乐','Music'),0,1],effects:[tr('音效','Effects'),0,1],ambience:[tr('环境声','Ambience'),0,1]}
export const beds=['music','effects','ambience']
export const audioTracks=['speech',...beds]
export const hasAudio=g=>audioTracks.some(k=>g?.[k]?.length)
export const grades={exposure:[tr('曝光','Exposure'),-12,12,0],contrast:[tr('对比度','Contrast'),.25,2,1],saturation:[tr('饱和度','Saturation'),0,3,1],
    temperature:[tr('色温','Temperature'),-1,1,0],vignette:[tr('暗角','Vignette'),0,1,0],bloom:[tr('辉光','Bloom'),0,2,0],hour:[tr('太阳时','Solar time'),0,240,12],fog:[tr('雾密度','Fog density'),0,1,0]}
export const channels=propertySpecs
function specification(kind,key){
    if(kind==='properties')return propertySpec(key)
    const table=kind==='mix'?buses:kind==='look'?grades:null
    if(table&&Object.hasOwn(table,key))return table[key]
}
export const round=x=>Math.round(x*1e7)/1e7
export const sections=new Set(['objects','variants','look','mix','properties'])
export const instant=new Set(['objects','variants','look','mix','properties','camera'])
const map={music:[0,2],effects:[0,2],ambience:[0,2],tracking:[1,2],shake:[0,1],captions:[0,1],face:[1,2,3]}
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
                const global=kind==='look'||kind==='mix'
                const channel=kind==='objects'||kind==='variants'?null:a[global?0:1]
                const who=global?kind==='mix'?tr('混音','Mix'):null:a[0]
                const what=kind==='variants'?name:specification(kind,channel)?.[0]
                const title=[who,what].filter(Boolean).join(' · ')||name
                out.push({id:kind+'/'+i,kind,i,who,channel,rows:a.at(-1),title,icon})
            })
        }else if(rows.length||kind==='camera')out.push({id:kind,kind,rows,title:name,icon})
    }
    return out
}
export const handles=[.28,.05,.55,1]
export const choice=[['linear',tr('线性','Linear')],['smooth',tr('缓入缓出','Ease in/out')],['cubic',tr('三次','Cubic')],['bezier',tr('贝塞尔','Bézier')],['step',tr('跳变','Step')]]
const modes=[['aim',tr('朝向','Orientation')],['focus',tr('焦点','Focus')],['both',tr('朝向与焦点','Orientation and focus')],['follow',tr('跟随','Follow')]]
const when=[tr('时间','Time'),'time'],begin=[tr('开始','Start'),'time'],end=[tr('结束','End'),'time'],fade=[tr('渐变秒数','Transition (s)'),'number',0]
const audioRow=[begin,[tr('音频','Audio'),'sound'],end,[tr('源偏移秒数','Source offset (s)'),'number',0],[tr('音量','Volume'),'number',0,4],
    [tr('淡入秒数','Fade in (s)'),'number',0],[tr('淡出秒数','Fade out (s)'),'number',0],[tr('循环播放','Loop'),'bool']]
const rows={
    camera:[when,[tr('位置','Position'),'vec'],[tr('目标','Target'),'vec'],[tr('视场角','FOV'),'number',.0001,178.9999],[tr('对焦距离','Focus distance'),'number',0],
        [tr('光圈半径','Aperture radius'),'number',0],[tr('切镜','Cut'),'bool'],[tr('横滚角','Roll'),'number',-36000,36000]],
    tracking:[[tr('目标','Target'),'node'],begin,end,fade,[tr('局部锚点','Local anchor'),'vec',-1e8,1e8],[tr('权重','Weight'),'number',.000001,1],[tr('模式','Mode'),modes]],
    shake:[begin,end,[tr('频率 Hz','Frequency (Hz)'),'number',.000001,60],[tr('平移','Translation'),'number',0,10],[tr('角度','Angle'),'number',0,30],fade],
    objects:[when,[tr('位置','Position'),'vec',-1e8,1e8],[tr('旋转','Rotation'),'vec',-1e6,1e6],[tr('缩放','Scale'),'vec',.000001,1e5],[tr('可见','Visible'),'bool'],[tr('跳变','Step'),'bool']],
    clips:[[tr('动画片段','Animation clips'),'animation'],[tr('占用秒数','Length (s)'),'number',.000001],[tr('播放倍率','Playback speed'),'number',.000001,100],fade,[tr('片内循环','Loop within clip'),'bool']],
    face:[[tr('形态名','Morph target'),'text'],begin,[tr('峰值','Peak'),'time'],end,[tr('强度','Strength'),'number',0,1]],
    captions:[begin,end,[tr('英文','English'),'text'],[tr('中文','Chinese'),'text']],
    music:audioRow,effects:audioRow,ambience:audioRow,
    speech:[begin,[tr('音频','Audio'),'sound'],[tr('口型','Lip sync'),'number',0,1],[tr('音量','Volume'),'number',0,4]],
    variants:[when,[tr('材质','Material'),'material']],
    markers:[when,[tr('事件名','Event name'),'text']]
}
export function fields({kind,channel}){
    if(rows[kind])return rows[kind]
    const [label,lo,hi]=specification(kind,channel)
    return [when,[label,kind==='properties'&&vectorTrack(channel)?'vec':'number',lo??0,hi??1],[tr('插值','Interpolation'),choice]]
}
function ensure(ok,msg){
    if(!ok)throw Error(msg)
}
const list=a=>Array.isArray(a)&&a.length<=4096
const text=s=>typeof s==='string'&&s!==''&&new TextEncoder().encode(s).length<=4096
function valid(v,[,type,lo,hi],duration){
    if(Array.isArray(type))return type.some(([key])=>key===v)
    if(type==='bool')return typeof v==='boolean'
    if(type==='material')return v===''||text(v)&&/^[A-Za-z_][A-Za-z_0-9]*$/.test(v)&&!v.includes('\n')
    if(type==='sound')return text(v)&&new TextEncoder().encode(v).length<=1024&&/\.(wav|ogg)$/i.test(v)&&
        !/[\\:\x00-\x1f]/.test(v)&&v.split('/').every(c=>c&&c!=='.'&&c!=='..')
    if(type==='time')return Number.isFinite(v)&&v>=0&&v<=duration
    const range=x=>Number.isFinite(x)&&(lo===undefined||x>=lo)&&(hi===undefined||x<=hi)
    if(type==='vec')return Array.isArray(v)&&v.length===3&&v.every(range)
    if(type==='number')return range(v)
    return text(v)
}
export function validate(g){
    ensure(g?.version===1&&Number.isFinite(g.duration)&&g.duration>0&&g.duration<=86400,tr('请检查版本号和时长','Check the version and duration'))
    const {duration}=g,sets=collections(g.collections)
    let bindings=0
    ensure(!('bars' in g)||typeof g.bars==='boolean',tr('宽银幕设置无效','Invalid widescreen settings'))
    ensure(!('fade' in g)||(Number.isFinite(g.fade)&&g.fade>=0&&g.fade<=duration/2),tr('淡入淡出不能超过总时长的一半','Fades cannot exceed half the total duration'))
    for(const [k,rows] of Object.entries(g)){
        if(['version','duration','fade','bars','collections'].includes(k))continue
        if(k==='processors'){checkProcessors(rows);continue}
        if(k==='inserts'){
            ensure(Array.isArray(rows)&&rows.length<=4,tr('最多可配置四条音轨','Select up to four audio buses'))
            const seen=new Set()
            for(const row of rows){
                ensure(Array.isArray(row)&&row.length===2&&typeof row[0]==='string'&&row[0]!=='master'&&
                    Object.hasOwn(buses,row[0])&&!seen.has(row[0]),tr('未找到总线或总线重复','Unknown or duplicate bus'))
                seen.add(row[0])
                checkProcessors(row[1],row[0])
                ensure(row[1].length,tr('每条总线至少需要一个处理节点','Each insert needs at least one processor'))
            }
            continue
        }
        ensure(Object.hasOwn(tracks,k)&&list(rows),tr('未知轨道或长度超限 · ','Unknown track or length limit exceeded · ')+k)
        if(!sections.has(k))continue
        const seen=new Set(),occupied=new Set()
        for(const r of rows){
            const col=k==='properties'?2:1
            ensure(Array.isArray(r)&&r.length===col+1&&r.slice(0,col).every(text)&&list(r[col])&&r[col].length,tr('无效轨道 · ','Invalid track · ')+k)
            const id=JSON.stringify(r.slice(0,col))
            ensure(!seen.has(id),tr('重复轨道 · ','Duplicate track · ')+id);seen.add(id)
            if(k==='properties'){
                const list=members(sets,r[0])
                bindings+=list.length
                ensure(bindings<=4096&&!(r[0].startsWith('@')&&r[1]==='light'),tr('材质集合绑定无效或超限','Invalid or excessive collection bindings'))
                for(const who of list)ensure(reserveChannel(occupied,who,r[1]),
                    tr('材质通道重复 · ','Overlapping material channels · ')+who+' · '+r[1])
            }
            if(k!=='objects'&&k!=='variants')ensure(specification(k,r[col-1]),tr('未知通道 · ','Unknown channel · ')+id)
        }
    }
    const switches=new Set(g.variants?.map(([name])=>name))
    for(const [who] of g.properties||[])for(const name of members(sets,who))ensure(!switches.has(name),
        tr('切换材质的物体请改用材质名称驱动属性 · ','Animate the material by name on a switching object · ')+name)
    for(const tracks of [g.variants,g.properties])if(tracks)
        ensure(tracks.length<=1024&&tracks.reduce((sum,r)=>sum+r.at(-1).length,0)<=65536,
            tr('材质轨道或关键帧数量超限','Too many material tracks or keys'))
    if(g.tracking?.length||g.shake?.length)ensure(g.camera?.length,tr('跟拍和震动需要镜头关键帧','Tracking and shake require camera keys'))
    ensure(!(g.shake?.length>128||g.tracking?.length>1024||g.objects?.length>1024),tr('轨道数量超限','Too many tracks'))
    for(const lane of lanes(g)){
        const {kind,rows,title}=lane
        const spec=fields(lane)
        if(audioTracks.includes(kind))ensure(rows.length<=256,title+tr(' 最多支持 256 段音频',' supports up to 256 audio clips'))
        let last=-1,stop=0
        for(const [i,r] of rows.entries()){
            const name=title+tr(' · 第 ',' · Line ')+(i+1)+tr(' 项',' items')
            ensure(Array.isArray(r),name+tr(' 需要关键帧数组',' requires a keyframe array'))
            const bezier=(kind==='look'||kind==='properties'||kind==='mix')&&r[2]==='bezier'
            ensure(spec.length+(bezier?1:0)===r.length||kind==='camera'&&r.length===7,name+tr(' 结构有误',' has an invalid structure'))
            if(bezier)ensure(Array.isArray(r[3])&&r[3].length===4&&r[3].every(v=>Number.isFinite(v)&&v>=0&&v<=1),
                name+tr(' 贝塞尔控制点需要四个 0 到 1 的数值',' needs four Bézier control values from 0 to 1'))
            r.slice(0,spec.length).forEach((v,j)=>ensure(valid(v,spec[j],duration),name+tr(' 请检查',' · Check ')+spec[j][0]))
            if(kind==='clips'){
                ensure(r[3]<=r[1],name+tr(' 渐变超出片段',' transition exceeds the clip'))
                stop+=r[1];continue
            }
            const t=r[first(kind)],len=spanOf(kind,r)
            if(sections.has(kind)&&i===0)ensure(t===0,name+tr(' 必须从 0 秒开始',' must start at 0 seconds'))
            if(instant.has(kind))ensure(t>last,name+tr(' 关键帧时间必须递增',' keyframe times must increase'))
            if(beds.includes(kind)){
                ensure(t>=stop-1e-9&&r[2]-t>=1/48000,name+tr(' 片段重叠或长度不足',' clips overlap or are too short'))
                ensure(r[5]+r[6]<=r[2]-t+1e-9,name+tr(' 淡入淡出超过片段',' fades exceed clip duration'))
            }
            if(['captions','tracking'].includes(kind))ensure(t>=stop,name+tr(' 片段不能重叠',' clips cannot overlap'))
            if(['speech','markers'].includes(kind))ensure(t>=last&&t<duration,name+tr(' 需按时间排序并早于结尾',' must be sorted by time and occur before the end'))
            if(times(kind).length>1)ensure(len>0,name+tr(' 结束时间应晚于开始',' must end after it starts'))
            if(kind==='shake')ensure(r[5]>0,name+tr(' 震动需要正数渐变',' shake requires a positive transition'))
            if(kind==='tracking'||kind==='shake')ensure((kind==='tracking'?r[3]:r[5])*2<=len,name+tr(' 渐变超过半段',' transition exceeds half the clip'))
            if(kind==='face')ensure(r[1]<r[2]&&r[2]<r[3],name+tr(' 峰值需在起止时间之间',' peak must be between start and end'))
            if(kind==='camera')ensure(Math.hypot(r[1][0]-r[2][0],r[1][2]-r[2][2])>1e-5,name+tr(' 镜头不能垂直对准目标',' camera cannot aim vertically at the target'))
            last=t;stop=beds.includes(kind)?r[2]:round(t+len)
        }
        if(kind==='clips')ensure(Math.abs(stop-duration)<=1e-6,tr('动作片段总长度应等于影片时长','Animation clips must span the movie duration'))
    }
    return g
}
export const decode=text=>validate(checkedJSON(text,tr('时间轴','Timeline')))
export function encode(g){
    const lines=Object.entries(g).map(([k,v])=>{
        const value=Array.isArray(v)&&v.length?'[\n    '+v.map(r=>JSON.stringify(r)).join(',\n    ')+'\n  ]':JSON.stringify(v)
        return '  '+JSON.stringify(k)+': '+value
    })
    return '{\n'+lines.join(',\n')+'\n}\n'
}
