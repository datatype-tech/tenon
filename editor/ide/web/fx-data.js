import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'

export const colors=['#ff946c','#56dec7','#ffc65e','#88aeff','#da8ffc','#f88ead']
export const kinds={smoke:tr('烟雾','Smoke'),spark:tr('火花','Spark'),fire:tr('火焰','Flame'),flash:tr('闪光源','Flash')}
export const shapes={point:tr('点','Point'),box:tr('盒体','Box'),sphere:tr('椭球','Ellipsoid'),disc:tr('圆盘','Disc')}
export const actions={time:tr('时间轴','Timeline'),impact:tr('落地时','On impact'),death:tr('消亡时','On death'),manual:tr('手动触发','Manual')}
export const modes={linear:tr('线性','Linear'),smooth:tr('平滑','Smooth'),cubic:tr('三次','Cubic'),step:tr('保持','Hold')}
export const zero=[0,0,0]
export const defaults={
    type:'smoke',shape:'point',offset:zero,extent:[.5,.5,.5],velocity:[0,.8,0],
    color:[.45,.48,.55],endColor:[.18,.2,.26],trigger:'time',enabled:true
}
/** Display names, authoring defaults, minimum and maximum in engine units. */
export const settings={
    start:[tr('起点（秒）','Start (s)'),0,0,60],end:[tr('终点（秒）','End (s)'),3,0,60],rate:[tr('每秒发射','Emission / s'),0,0,61440],
    burst:[tr('突发数量','Burst count'),0,0,512],lifetime:[tr('寿命（秒）','Lifetime (s)'),1.7,.001,120],
    radius:[tr('初始半径','Start radius'),.12,.000001,1e4],endRadius:[tr('结束半径','End radius'),.64,0,1e4],
    spread:[tr('散射速度','Spread speed'),.22,0,1e4],gravity:[tr('垂直加速度','Vertical acceleration'),.35,-1e3,1e3],
    drag:[tr('阻力','Drag'),.45,0,100],turbulence:[tr('湍流','Turbulence'),.5,0,1e3],bounce:[tr('回弹','Bounce'),0,0,1],
    stretch:[tr('拉伸时间','Stretch time'),0,0,5],density:[tr('密度','Density'),.7,0,1e3]
}
export const scheduled=e=>(e.trigger??'time')==='time'
export const event=t=>t==='impact'||t==='death'
export const ticks=t=>Math.floor(t*120+.5)
export const duration=d=>d.duration??3
export const inside=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi
const vector=(p,lo,hi)=>Array.isArray(p)&&p.length===3&&p.every(x=>inside(x,lo,hi))
const label=x=>typeof x==='string'&&x.trim()&&new TextEncoder().encode(x).length<=128
const object=(o,fields)=>o&&typeof o==='object'&&!Array.isArray(o)&&
    Object.keys(o).every(k=>o[k]!==null&&fields.includes(k))
const allowed=['name','keys','source',...Object.keys(settings),...Object.keys(defaults)]
function check(e,d,names){
    if(!object(e,allowed)||!label(e.name)||names.has(e.name))return false
    const t=e.trigger??'time'
    if(!Object.hasOwn(kinds,e.type??'smoke')||!Object.hasOwn(shapes,e.shape??'point')||
        !Object.hasOwn(actions,t)||typeof (e.enabled??true)!=='boolean')return false
    if(event(t)?!names.has(e.source):'source' in e)return false
    if(!scheduled(e)&&(!e.burst||e.rate||['keys','start','end'].some(k=>k in e)))return false
    for(const [k,[,,lo,hi]] of Object.entries(settings))
        if(k in e&&!inside(e[k],k==='radius'?Number.MIN_VALUE:lo,hi))return false
    if(!Number.isInteger(e.burst??0))return false
    const a=e.start??0,b=e.end??duration(d)
    if(b>duration(d)||ticks(b)<=ticks(a))return false
    for(const k of ['color','endColor','extent'])if(k in e&&!vector(e[k],0,1e4))return false
    if(!vector(e.offset??zero,-1e5,1e5)||!vector(e.velocity??zero,-1e4,1e4))return false
    if(!e.keys)return !('keys' in e)
    return Array.isArray(e.keys)&&e.keys.length>0&&e.keys.length<=256&&e.keys.every((k,n)=>
        object(k,['time','rate','offset','ease'])&&inside(k.time,0,b-a+1e-9)&&
        (n?k.time>e.keys[n-1].time:k.time===0)&&inside(k.rate??0,0,61440)&&
        vector(k.offset??zero,-1e5,1e5)&&Object.hasOwn(modes,k.ease??'linear'))
}
/** Parse and validate a particle effect document.
 * @param text Effect document as JSON text.
 * @return The validated effect document.
 */
export function readEffect(text){
    if(new TextEncoder().encode(text).length>1048576)throw Error(tr('粒子资源最多 1 MiB','Particle assets are limited to 1 MiB'))
    const d=checkedJSON(text,tr('粒子系统','Particle system'))
    if(!object(d,['version','seed','wind','floor','duration','loop','emitters'])||
        d.version!==1||!Array.isArray(d.emitters)||d.emitters.length>32||
        !inside(duration(d),1/120,60)||!inside(d.floor??0,-1e6,1e6)||!vector(d.wind??zero,-1000,1000)||
        !Number.isInteger(d.seed??0)||!inside(d.seed??0,0,2147483645)||typeof (d.loop??true)!=='boolean')
        throw Error(tr('请检查版本、发射器、时长、随机种子与风场','Check the version, emitters, duration, seed and wind'))
    const names=new Set()
    for(const [i,e] of d.emitters.entries()){
        if(!check(e,d,names))throw Error(tr('第 ','Emitter ')+(i+1)+tr(' 个发射器有误 · 检查参数、关键帧与触发顺序',' is invalid. Check parameters, keyframes and trigger order.'))
        names.add(e.name)
    }
    return d
}
/** Serialize and validate a particle effect document.
 * @param d Effect document to serialize.
 * @return Formatted JSON text with a trailing newline.
 */
export function encodeEffect(d){
    const text=JSON.stringify(d,null,2)+'\n'
    readEffect(text)
    return text
}
export function unique(data,prefix){
    const names=new Set(data.emitters.map(e=>e.name))
    prefix=Array.from(prefix||'Emitter').slice(0,24).join('')
    if(!names.has(prefix))return prefix
    let i=2
    while(names.has(prefix+i))i++
    return prefix+i
}
