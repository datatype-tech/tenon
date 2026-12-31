import {tr,span,el} from './core.js'
import {edge,compatible} from './sole-data.js'
import {choice,field} from './rig-input.js'

const modes=[['0',tr('平地','Flat')],['1',tr('斜坡','Slope')],['2',tr('移动平台','Moving platform')],['3',tr('台阶','Step')],['-1',tr('悬空','Airborne')]]
const preset={
    1:{id:1,slopeX:.12,height:.015},
    2:{id:2,x:.045,turn:6,height:.025},
    3:{id:3,height:.08},
    '-1':{id:-1}
}

/** Author the current input segment only. Store a new immutable value for every edit so
 * replaying an earlier segment restores both its intent and its support transform.
 */
export function surfaceFields(v,box){
    const body=el('div','stack')
    function edit(surface,redraw=false){
        v.surface=surface
        v.direct({})
        if(redraw)sync()
    }
    const profile=v.data.plant.sole
    const items=profile?[...modes,['4',tr('台阶边缘','Step edge')]]:modes
    const select=choice(box,tr('支撑面预览','Support preview'),items,v.surface?.id??0,
        id=>edit(id==='4'?edge(profile):preset[id],true))
    box.append(body)
    function sync(){
        const surface=compatible(v.surface,profile)
        select.value=String(surface?.id??0)
        body.replaceChildren()
        if(!surface||surface.id===-1)return
        if(surface.heights)probes(body,v,edit)
        const plane=surface.heights?[]:[
            ['height',tr('台面高度 m','Height (m)'),.5],['slopeX',tr('横坡 %','Side slope (%)'),100,100],['slopeZ',tr('纵坡 %','Forward slope (%)'),100,100]
        ]
        for(const [key,title,max,unit=1] of [...plane,
            ['x',tr('横移 m/s','Lateral (m/s)'),20],['z',tr('纵移 m/s','Forward (m/s)'),20],['turn',tr('台面转速 °/s','Turn (°/s)'),360]
        ])field(body,title,(surface[key]??0)*unit,n=>edit({...v.surface,[key]:n/unit}),[-max,max,'any'])
        body.append(span(tr('仅用于本段回放，滑移按脚踝相对支撑面的位移统计。','Affects this segment only. Slip is measured as ankle movement relative to the support.'),'muted small'))
    }
    v.syncSurface=sync
    sync()
}

/** Each height describes the surface directly below the corresponding foot point. */
function probes(box,v,edit){
    const titles=v.data.plant.sole.points?.map((_,i)=>tr('点 ','Probe ')+(i+1))??
        [tr('中心','Centre'),tr('左前','Front left'),tr('右前','Front right'),tr('左后','Back left'),tr('右后','Back right')]
    for(const [i,title] of titles.entries()){
        const h=v.surface.heights[i],missing=h===-2
        function set(value){
            const heights=[...v.surface.heights]
            heights[i]=value
            edit({...v.surface,heights})
        }
        const row=el('div','row')
        const node=field(row,title+' cm',missing?0:100*h,n=>set(n/100),[-50,50,'any'])
        node.parentElement.classList.add('fill')
        node.disabled=missing
        const hit=el('input')
        hit.type='checkbox'
        hit.title=title+tr(v.data.plant.sole.points?' 支撑':'支撑',' contact')
        hit.setAttribute('aria-label',hit.title)
        hit.checked=!missing
        hit.onchange=()=>{
            set(hit.checked?0:-2)
            node.value=0
            node.disabled=!hit.checked
        }
        row.append(hit)
        box.append(row)
    }
    box.append(span(tr('绿点接地，黄色有间隙，红线表示穿透，灰点表示落空。','Green touches ground, amber indicates space, red shows penetration and grey indicates a miss.'),'small muted'))
}
