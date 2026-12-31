import {tr,state as S,el,span,input} from './core.js'

/** Read slopes from the world matrix so nested, mirrored and sheared floors are described correctly. */
function angle(name){
    const m=S.scene.byName.get(name)?.world
    if(!m?.length)return 0
    const x=m[6]*m[8]-m[10]*m[4]
    const y=m[10]*m[0]-m[2]*m[8]
    const z=m[2]*m[4]-m[6]*m[0]
    return Math.atan2(Math.hypot(x,z),Math.abs(y))*180/Math.PI
}

export function floorOptions(body,items,primary,space,last){
    const panel=el('div','stack nav-layered')
    const data=new Map(items.map(n=>[n.name,angle(n.name)]))
    const lands=new Set(items.filter(n=>(n.values.mesh||n.values.type)==='terrain').map(n=>n.name))
    const saved=last?.floor?.split(',')||[]
    const pending=new Set(saved.filter(name=>data.has(name)&&!lands.has(name)&&name!==primary.value))
    const slope=input(tr('最大坡度','Max slope'),last?.slope??(lands.has(primary.value)||data.get(primary.value)>.001?45:0),'number')
    slope.min=0
    slope.max=85
    slope.step='any'
    slope.required=true
    slope.id='route-slope'
    const line=el('label','row'),hint=span('','small muted fill')
    line.append(span(tr('最大坡度 °','Max slope °'),'small sub'),slope,hint)
    const details=el('details','route-floors'),summary=el('summary','sub')
    const list=el('div','stack scroller'),filter=input(tr('查找其他平面或箱体','Find more planes or boxes'),'','search')
    details.append(summary,filter,list)
    panel.append(line)
    if(items.length>1)panel.append(details)
    body.append(panel)
    const names=()=>[primary.value,...(space.value==='xyz'&&!lands.has(primary.value)?[...pending]:[])]
    const high=()=>Math.max(...names().map(name=>data.get(name)||0))
    function redraw(){
        details.hidden=lands.has(primary.value)
        if(details.hidden){hint.textContent=tr('保留高程，跳过水下与陡坡','Keep elevation. Skip water and steep slopes');return}
        summary.textContent=tr('其他行走面 · ','Other walkable surfaces · ')+pending.size+tr(' 个',' total')
        hint.textContent=tr('已选最陡 ','Steepest selection ')+Number(high().toFixed(2))+'°'
    }
    function render(){
        const query=filter.value.toLowerCase()
        list.replaceChildren()
        let found=0
        for(const [name,tilt] of data){
            if(lands.has(name)||name===primary.value||!name.toLowerCase().includes(query))continue
            if(++found>100){list.append(span(tr('请缩小筛选范围','Narrow the filter'),'muted small'));break}
            const row=el('label','row'),add=input(name,'','checkbox')
            add.dataset.floor=name
            add.checked=pending.has(name)
            add.oninput=()=>{
                if(add.checked)pending.add(name)
                else pending.delete(name)
                redraw()
            }
            row.append(add,span(name,'truncate fill'),span(Number(tilt.toFixed(2))+'°','small muted'))
            list.append(row)
        }
        if(!found)list.append(span(tr('没有其他匹配项','No other matches'),'muted small'))
        redraw()
    }
    primary.oninput=()=>{
        pending.delete(primary.value)
        if(lands.has(primary.value)){
            space.value='xyz'
            if(!slope.valueAsNumber)slope.value=45
        }
        render()
    }
    filter.oninput=render
    details.ontoggle=()=>{if(details.open)render()}
    redraw()
    return {
        selected:()=>names().join(','),
        slope:()=>space.value==='xyz'?slope.valueAsNumber:0,
        error(){
            panel.hidden=space.value!=='xyz'
            if(panel.hidden&&lands.has(primary.value))return tr('地形需要三维坐标','Terrain needs 3D coordinates')
            if(names().length>64)return tr('一次最多选择 64 个行走面','Select up to 64 walkable surfaces')
            if(!panel.hidden&&!slope.validity.valid)return tr('最大坡度应为 0 至 85 度','Max slope must be 0–85 degrees')
            if(high()>(panel.hidden?0:slope.valueAsNumber)+.00001)
                return panel.hidden?tr('倾斜的地面需要三维坐标','Inclined ground requires 3D coordinates'):tr('所选地面超过最大坡度','Ground exceeds the slope limit')
            return ''
        }
    }
}
