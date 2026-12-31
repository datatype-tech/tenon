import {tr} from './project-language.js'

function stick(value,threshold){
    const v=Math.max(-1,Math.min(1,value)),low=Math.max(0,threshold)
    if(Math.abs(v)<=low)return 0
    return (v<0?v+low:v-low)/(1-low)
}

const spec=(label,out,inputs,evaluate)=>({label,out,inputs,evaluate})

/** The asset stores operator names. Each signature is shared by the validator and the inspector. */
export const calculations={
    number:spec(tr('数值','Number'),'number',['any'],(a)=>a),
    bool:spec(tr('开关','Boolean'),'bool',['any'],(a)=>Number(a!==0)),
    axis:spec(tr('摇杆轴','Stick axis'),'axis',['any'],(a)=>Math.max(-1,Math.min(1,a))),
    add:spec(tr('加','Add'),'number',['number','number'],(a,b)=>a+b),
    subtract:spec(tr('减','Subtract'),'number',['number','number'],(a,b)=>a-b),
    multiply:spec(tr('乘','Multiply'),'number',['number','number'],(a,b)=>a*b),
    divide:spec(tr('安全除法','Safe divide'),'number',['number','number'],(a,b)=>b===0?0:a/b),
    min:spec(tr('最小值','Minimum'),'number',['number','number'],(a,b)=>Math.min(a,b)),
    max:spec(tr('最大值','Maximum'),'number',['number','number'],(a,b)=>Math.max(a,b)),
    abs:spec(tr('绝对值','Absolute'),'number',['number'],(a)=>Math.abs(a)),
    negate:spec(tr('取反数','Negate'),'number',['number'],(a)=>-a),
    floor:spec(tr('向下取整','Floor'),'number',['number'],(a)=>Math.floor(a)),
    ceil:spec(tr('向上取整','Ceiling'),'number',['number'],(a)=>Math.ceil(a)),
    round:spec(tr('四舍五入','Round'),'number',['number'],(a)=>Math.floor(a+.5)),
    clamp:spec(tr('限制范围','Clamp'),'number',['number','number','number'],(a,b,c)=>Math.max(Math.min(b,c),Math.min(Math.max(b,c),a))),
    lerp:spec(tr('线性插值','Lerp'),'number',['number','number','number'],(a,b,c)=>a+(b-a)*Math.max(0,Math.min(1,c))),
    normalize:spec(tr('区间归一化','Normalize to range'),'number',['number','number','number'],(a,b,c)=>b===c?0:Math.max(0,Math.min(1,(a-b)/(c-b)))),
    deadzone:spec(tr('摇杆死区','Dead zone'),'axis',['axis','number'],(a,b)=>stick(a,b)),
    eq:spec(tr('等于','Equal'),'bool',['number','number'],(a,b)=>Number(a===b)),
    ne:spec(tr('不等于','Not equal'),'bool',['number','number'],(a,b)=>Number(a!==b)),
    gt:spec(tr('大于','Greater'),'bool',['number','number'],(a,b)=>Number(a>b)),
    ge:spec(tr('大于等于','Greater or equal'),'bool',['number','number'],(a,b)=>Number(a>=b)),
    lt:spec(tr('小于','Less'),'bool',['number','number'],(a,b)=>Number(a<b)),
    le:spec(tr('小于等于','Less or equal'),'bool',['number','number'],(a,b)=>Number(a<=b)),
    all:spec(tr('与','And'),'bool',['bool','bool'],(a,b)=>Number(a!==0&&b!==0)),
    any:spec(tr('或','Or'),'bool',['bool','bool'],(a,b)=>Number(a!==0||b!==0)),
    not:spec(tr('非','Not'),'bool',['bool'],(a)=>Number(a===0)),
    select:spec(tr('条件选值','Select'),'number',['bool','number','number'],(a,b,c)=>a!==0?b:c)
}

export const compatible=(expected,actual)=>expected==='any'||expected===actual||expected==='number'&&actual==='axis'
export const pure=n=>n?.op==='math'
export const split=n=>n.op==='branch'||n.op==='if'
export const acceptsSource=n=>!['event','wait','read','function','math'].includes(n.op)
export const channels=['move','aim','turn','pitch']
export const actions=['jump','fire','dash','guard','pause','start','reset','mute']
export const inputs=[...channels,...actions,'ui','tick']
export const channelType=k=>channels.includes(k)?'axis':actions.includes(k)?'bool':'number'

/** Restrict the amount only once per operator so previews agree with Bid on intermediate results. */
export function calculate(key,a,b,c){
    const value=calculations[key].evaluate(a,b,c)
    return Math.max(-1e6,Math.min(1e6,value))
}

export function operandName(key,i){
    if(key==='select')return [tr('条件','Condition'),tr('为真','True'),tr('为假','False')][i]
    if(key==='lerp')return [tr('起点','Start'),tr('终点','End'),tr('比例','Alpha')][i]
    if(key==='clamp'||key==='normalize')return [tr('输入','Input'),tr('下界','Lower'),tr('上界','Upper')][i]
    if(key==='deadzone')return [tr('摇杆轴','Stick axis'),tr('阈值','Threshold')][i]
    return 'ABC'[i]
}
