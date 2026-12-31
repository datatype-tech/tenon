import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'
export const path='assets/tenon.controls.json'
export const modes={keys:['Keyboard',tr('键鼠','Keyboard & mouse')],pad:['Gamepad2',tr('手柄','Controller')],touch:['Pointer',tr('触屏','Touch')],hints:['Info',tr('提示','Hints')]}
export const labels={left:tr('向左','Left'),right:tr('向右','Right'),'aim-up':tr('视角上移','Look up'),'aim-down':tr('视角下移','Look down'),jump:tr('跳跃 / 确认','Jump / Confirm'),
    fire:tr('主动作','Primary'),dash:tr('冲刺','Dash'),guard:tr('防御','Guard'),start:tr('开始','Start'),pause:tr('暂停','Pause'),reset:tr('复位','Reset'),mute:tr('静音','Mute')}
export const actions={...labels,none:tr('停用','Disabled')}
export const touchActions={...labels,previous:tr('上一项','Previous'),next:tr('下一项','Next'),back:tr('返回','Back'),settings:tr('设置','Settings')}
export const sides={left:tr('左侧','Left'),right:tr('右侧','Right'),primary:tr('主按钮','Primary button')}
export const gamepad=['PadCross','PadCircle','PadSquare','PadTriangle','PadL1','PadR1','PadL2','PadR2']
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
export const keyboard=[...alphabet,'Space','Shift','MouseRight']
const captions={Space:tr('空格','Space'),Shift:tr('左 Shift','Left Shift'),MouseRight:tr('鼠标右键','Right mouse button'),PadCross:'×',PadCircle:'○',PadSquare:'□',PadTriangle:'△'}
const xbox=['A','B','X','Y','LB','RB','LT','RT']
export const mark=source=>captions[source]||source.replace(/^Pad/,'')
export const caption=source=>gamepad.includes(source)?mark(source)+'  /  '+xbox[gamepad.indexOf(source)]:mark(source)
const defaults={A:'left',D:'right',I:'aim-up',S:'aim-down',W:'auto',J:'fire',K:'dash',L:'guard',P:'pause',M:'mute',
    R:'reset',Space:'jump',Shift:'dash',MouseRight:'guard',PadCross:'jump',PadCircle:'guard',PadSquare:'fire',
    PadTriangle:'pause',PadR1:'dash',PadL2:'guard',PadR2:'fire'}
export const names={...actions,auto:tr('跟随镜头模式','Use camera mode')}
export const fallback=k=>defaults[k]||'none'
export const override=(doc,k)=>doc.bindings?.find(row=>row[0]===k)?.[1]
export const mapped=(doc,k)=>override(doc,k)??fallback(k)
export function assign(doc,key,value){
    const rows=(doc.bindings||[]).filter(([x])=>x!==key)
    if(value&&value!==fallback(key))rows.push([key,value])
    doc.bindings=rows
}
const valid=(v,max=96)=>typeof v==='string'&&v.length>0&&!/[\x00-\x1f\ud800-\udfff]/u.test(v)&&new TextEncoder().encode(v).length<=max
export function validate(doc){
    if(doc?.version!==1||Object.keys(doc).some(k=>!['version','bindings','touch','hints'].includes(k)))
        throw Error(tr('操作设置仅支持 version 1、bindings、touch 与 hints','Controls support version 1, bindings, touch and hints only'))
    function check(name,n,limit,test){
        if(!(name in doc))return
        if(!Array.isArray(doc[name])||doc[name].length>limit)throw Error(name+tr(' 须为不超过 ',' must be an array of up to ')+limit+tr(' 项的数组',' items'))
        doc[name].forEach((r,i)=>{
            if(!Array.isArray(r)||r.length!==n||!r.every(x=>valid(x))||!test(...r))
                throw Error(name+tr(' 第 ',' item ')+(i+1)+tr(' 项无效，请检查名称、重复项、数量或文本长度',' is invalid. Check names, duplicate entries, counts and text length.'))
        })
    }
    const seen=new Set(),counts={left:0,right:0,primary:0}
    check('bindings',2,47,(k,v)=>(keyboard.includes(k)||gamepad.includes(k))&&
        Object.hasOwn(actions,v)&&!seen.has(k)&&seen.add(k))
    check('touch',4,6,(group,action,icon)=>{
        if(!Object.hasOwn(sides,group)||!Object.hasOwn(touchActions,action)||!valid(icon,12))return false
        counts[group]++
        return counts.left<=2&&counts.primary<=1&&(counts.right+counts.primary)<=4
    })
    check('hints',2,8,k=>valid(k,48))
    return doc
}
export function parseControls(text){
    if(new TextEncoder().encode(text).length>65536)throw Error(tr('操作设置不得超过 64 KiB','Controls are limited to 64 KiB'))
    return validate(checkedJSON(text,tr('操作设置','Controls')))
}
export function encode(doc){
    const rows=['  "version": 1']
    for(const name of ['bindings','touch','hints']){
        if(!doc[name]?.length)continue
        rows.push('  "'+name+'": [\n    '+doc[name].map(x=>JSON.stringify(x)).join(',\n    ')+'\n  ]')
    }
    return '{\n'+rows.join(',\n')+'\n}\n'
}
export function template(motion,orbit,matching=false){
    const left=motion?'行走':orbit?'环绕左':'向左',right=motion?'奔跑':orbit?'环绕右':'向右'
    const primary=orbit?'确认':'跳跃'
    const touch=[['left','left','‹',left],['left','right','›',right]]
    const hints=[['A',left],['D',right],['Space',primary]]
    if(motion&&matching){
        touch.push(['right','guard','⇄','匹配 / 动画图'],['right','dash','↯','倒地 / 起身'],['right','fire','◇','敬礼'])
        hints.push(['J','敬礼'],['W S','环绕'],['K','倒地 / 起身'],['L','匹配 / 动画图'])
    }else if(orbit||motion){
        touch.push(['right','aim-up',motion?'↶':'↑',motion?'左转':'抬高'],['right','aim-down',motion?'↷':'↓',motion?'右转':'降低'])
        hints.push(['W S',motion?'环绕':'升降'])
    }else{
        touch.push(['right','fire','J','主动作'],['right','dash','K','冲刺'],['right','guard','L','防御'])
        hints.push(['J K L','主动作 / 冲刺 / 防御'])
    }
    touch.push(['primary','jump',orbit?'◇':'↑',primary]);hints.push(['P','暂停'])
    return {touch,hints}
}
export function sourceKey(code){
    if(/^(?:Key[A-Z]|Digit[0-9])$/.test(code))return code.at(-1)
    if(code==='ShiftLeft')return 'Shift'
    if(code==='Space')return code
}
export function sourceButtons(device){
    const raw=device.mapping===''&&device.axes.length>=6&&device.buttons.length<16&&
        /dualshock|dualsense|054c/i.test(device.id)
    const order=raw?[2,0,1,3,4,5,6,7]:[0,1,2,3,4,5,6,7]
    return order.filter((_,i)=>device.buttons[i]?.pressed||i>=6&&device.buttons[i]?.value>.2).map(i=>gamepad[i])
}
