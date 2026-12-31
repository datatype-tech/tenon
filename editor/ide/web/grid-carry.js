import {tr,el,span} from './core.js'

const options=[
    ['',tr('场景初始值','Reset in each scene')],
    ['motion',tr('刚体运动和显隐','Rigid body and visibility')],
    ['motion-only',tr('仅刚体运动','Rigid body only')],
    ['world',tr('世界变换和显隐','World pose and visibility')],
    ['local',tr('局部变换和显隐','Local pose and visibility')],
    ['world-only',tr('仅世界变换','World pose only')],
    ['local-only',tr('仅局部变换','Local pose only')],
    ['enabled',tr('仅显隐','Visibility only')]
]
const names=input=>[...new Set(input.value.split(/[,，\s]+/).filter(Boolean))]
const channel=p=>(p.pose??'local')==='none'?'enabled':(p.motion?'motion':p.pose??'local')+(p.enabled===false?'-only':'')

/** Match the engine's bounded declaration format. Names can include a layer prefix. */
export function carryRows(rows=[]){
    const error=()=>{throw Error(tr('切区保留设置无效，请检查名称、变换和显隐','Invalid transition settings. Check names, transforms and visibility'))}
    if(!Array.isArray(rows)||rows.length>512)error()
    const seen=new Set()
    for(const p of rows){
        if(!p||typeof p.name!=='string'||!/^[A-Za-z_]\w{0,193}$/.test(p.name)||p.name==='Game'||seen.has(p.name)||
            Object.keys(p).some(k=>!['name','pose','enabled','motion'].includes(k))||
            ('pose' in p&&!['local','world','none'].includes(p.pose))||
            ('motion' in p&&(typeof p.motion!=='boolean'||p.motion&&p.pose!=='world'))||
            ('enabled' in p&&typeof p.enabled!=='boolean')||p.pose==='none'&&p.enabled===false)error()
        seen.add(p.name)
    }
    return rows
}

/** Bind each choice to its entity name so that reordering the pinned list cannot transfer edits. */
export function carryFields(form,pin,initial){
    const panel=el('div','grid-carry stack')
    const controls=new Map(carryRows(initial).map(p=>[p.name,channel(p)]))
    function draw(){
        const keys=names(pin)
        if(keys.length>512)keys.sort((a,b)=>Number(!!controls.get(b))-Number(!!controls.get(a)))
        panel.hidden=!keys.length
        panel.replaceChildren(span(tr('切换区域时保留','Keep across regions'),'small sub'))
        for(const name of keys.slice(0,512)){
            const line=el('label','row'),select=el('select')
            const title=span(name,'mono truncate')
            title.title=name
            select.id='grid-state-'+name
            select.append(...options.map(([key,text])=>new Option(text,key)))
            select.value=controls.get(name)||''
            const describe=()=>{
                select.title=select.value.startsWith('motion')?
                    tr('在每个区域激活后调用 world.bind_body 绑定动态或运动学刚体','After each activation call world.bind_body for a dynamic or kinematic body'):
                    select.selectedOptions[0].textContent
            }
            describe()
            select.oninput=()=>{controls.set(name,select.value);describe()}
            line.append(title,select)
            panel.append(line)
        }
        if(keys.length>512)panel.append(span(tr('最多保留 512 项，已选项优先显示','Up to 512 entries. Selected entities are listed first.'),'small muted'))
    }
    pin.addEventListener('input',draw)
    form.append(panel)
    draw()
    return ()=>{
        const result=[]
        for(const name of names(pin)){
            const kind=controls.get(name)
            if(!kind)continue
            const enabled=!kind.endsWith('-only')
            if(kind.startsWith('motion'))result.push({name,pose:'world',enabled,motion:true})
            else result.push({name,pose:kind==='enabled'?'none':kind.split('-')[0],enabled})
        }
        return carryRows(result)
    }
}

/** This list describes the whole world and does not imply a given actor is loaded. */
export function carrySummary(rows){
    const box=el('details','grid-assets grid-carried')
    box.append(el('summary','',tr('切区保留 · ','Keep across regions · ')+rows.length))
    for(const item of rows){
        const row=el('div','row'),name=span(item.name,'mono fill truncate')
        name.title=item.name
        row.append(name,span(options.find(([k])=>k===channel(item))[1],'small muted'))
        box.append(row)
    }
    if(rows.some(item=>item.motion))
        box.append(span(tr('激活区域后用 world.bind_body 绑定刚体','Bind with world.bind_body after activation'),'small muted'))
    return box
}
