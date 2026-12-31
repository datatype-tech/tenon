import {tr,el,span,input,btn} from './core.js'

/** Optional HLOD thresholds edit the same metre and percentage units as the first proxy. */
export function tierFields(form,values,tiers=[]){
    if(!Array.isArray(tiers)||tiers.length>3)throw Error(tr('最多再添加三个远景层级','Add up to three more distant tiers'))
    const box=el('section','grid-tiers'),list=el('div','grid-tier-list')
    const head=el('div','row'),add=btn('Plus',tr('添加远景层级','Add distant tier'),append,tr('添加层级','Add tier'),'solid',13)
    add.id='grid-add-tier'
    head.append(span(tr('分级远景','Distant tiers'),'fill'),span(tr('L1 已启用','L1 enabled'),'muted small'),add)
    box.append(head,list)
    form.append(box)
    const labels=[['distance',tr('起始 / m','Start / m'),0,1000000],['ratio',tr('面数 / %','Tris / %'),1,100],['error',tr('容差 / m','Tolerance / m'),0,10000]]
    let rows=[]
    const read=row=>({distance:row.distance.valueAsNumber,ratio:row.ratio.valueAsNumber/100,
        error:row.error.valueAsNumber})
    function draw(data,emit){
        list.replaceChildren()
        add.disabled=data.length>=3
        if(data.length){
            const titles=el('div','grid-tier sub small')
            titles.append(span(''),...labels.map(l=>span(l[1])))
            list.append(titles)
        }
        rows=data.map((tier,i)=>{
            const group=el('div','grid-tier'),row={},name='L'+(i+2)
            group.append(span(name,'grid-depth depth'+(i+2)))
            for(const [key,label,min,max] of labels){
                const value=key==='ratio'?Number((tier[key]*100).toPrecision(12)):tier[key]
                const field=input(name+' '+label,value,'number')
                field.id='grid-tier-'+(i+2)+'-'+key
                field.step='any'
                field.required=true
                field.min=min
                field.max=max
                row[key]=field
                group.append(field)
            }
            group.append(btn('X',tr('移除 ','Remove ')+name,()=>draw(rows.filter(r=>r!==row).map(read),true),'','square',13))
            list.append(group)
            return row
        })
        if(emit)form.dispatchEvent(new Event('input',{bubbles:true}))
    }
    function append(){
        if(!form.reportValidity())return
        const data=rows.map(read)
        const prev=data.at(-1)||read({...values,distance:values.near})
        const far=values.far.valueAsNumber
        if(prev.distance>=far||prev.ratio<=.01)throw Error(tr('增加远景层级需要预留距离和高于 1% 的三角形比例','Leave space between tiers and set the triangle ratio above 1% to add a tier'))
        data.push({distance:Number(((prev.distance+far)/2).toPrecision(8)),
            ratio:Math.max(.01,prev.ratio/2),error:Math.min(10000,prev.error*2)})
        draw(data,true)
        rows.at(-1).distance.focus()
    }
    draw(tiers,false)
    return ()=>rows.map(read)
}

export const tierColor=['#79dcb8','#8ab5e9','#c6a1f7','#e7ce79','#65d5db']

/** Resolve only validated, bounded cluster descriptions from optional world metadata. */
export function clusters(grid){
    const groups=new Map()
    if(grid?.clusters===undefined)return groups
    if(!Array.isArray(grid.clusters)||grid.clusters.length>3072)throw Error(tr('分区层级数量有误','Invalid partition tier count'))
    for(const c of grid.clusters){
        if(typeof c?.name!=='string'||groups.has(c.name)||![2,3,4].includes(c.tier)||
            !Array.isArray(c.cells)||!c.cells.length||c.cells.length>4**(c.tier-1)||
            c.cells.some(name=>typeof name!=='string')||new Set(c.cells).size!==c.cells.length)
            throw Error(tr('远景模型单元列表有误','Invalid distant model cell list'))
        groups.set(c.name,c)
    }
    return groups
}

/** Expand visible aggregate layers into leaf cells for the editor map. */
export function cellLevels(groups,layers){
    const active=new Map()
    for(const layer of layers){
        const group=groups.get(layer.name)
        if(group)for(const cell of group.cells)active.set(cell,group.tier)
        else active.set(layer.name,layer.level.endsWith('_Proxy.tnm')?1:0)
    }
    return active
}
