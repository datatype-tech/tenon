import {tr,state as S,act,api,el,btn,span,base,dir,join,demo,file,on,textOf,dirty,blank,clamp,bytes} from './core.js'
import {regionData,gridMap} from './grid-map.js'
import {checkedJSON} from './json-data.js'
import {carrySummary} from './grid-carry.js'
import {cellLevels,clusters} from './grid-tiers.js'
import {panel} from './dialogs.js'
import {sourcePreview} from './grid-stream.js'

const formatted=x=>Number(x.toFixed(3)).toLocaleString('en-US')
const fixed=n=>String(n).padStart(2,'0')
function bar(map){
    const buttons=el('div','grid-zoom row')
    buttons.append(btn('Minus',tr('缩小','Zoom out'),()=>map.zoomAt(.8)),btn('Scan',tr('显示全部','Show all'),map.fit),
        btn('Plus',tr('放大','Zoom in'),()=>map.zoomAt(1.25)))
    return buttons
}

function entry(name,label,path,kind=''){
    const exists=file(path)
    const row=btn('Layers',tr('打开 ','Open ')+name,()=>act.open(path,'visual'),'','grid-row '+kind,14)
    row.disabled=!exists
    row.append(span(name,'fill truncate'),span(label,'tag'))
    return row
}

async function render(tab,row,button){
    if(dirty(tab))throw Error(tr('请保存分区文件再渲染','Save the partition before rendering'))
    const text=textOf(tab)
    button.disabled=true
    button.lastChild.textContent=tr('正在渲染…','Rendering…')
    try{
        const result=await api('grid',{action:'render',path:tab.path,region:row.name})
        if(S.tab!==tab||!button.isConnected||textOf(tab)!==text)return
        const box=el('div','grid-picture stack'),img=el('img')
        img.src='data:image/png;base64,'+result.image
        img.alt=row.name
        box.append(img,span([result.entities+tr(' 个实体',' entities'),result.materials+tr(' 份材质',' materials'),
            formatted(result.triangles)+tr(' 个三角形',' triangles')].join('  ·  '),'sub'))
        await panel(tr('区域渲染 · ','Region render · ')+row.name,box,[['',tr('关闭','Close')]],'grid-result')
    }finally{
        button.disabled=false
        button.lastChild.textContent=tr('渲染区域','Render region')
    }
}

/** Display both handwritten manifests and generated grids in desktop and browser projects. */
function start(tab,host,world){
    const rows=regionData(world),g=world.grid,groups=clusters(g)
    const main=el('div','grid-view'),top=el('div','grid-head row'),stage=el('div','grid-stage')
    const aside=el('aside','grid-aside scroller'),foot=el('div','grid-foot row')
    const tools=el('div','grid-legend row'),folder=dir(tab.path)
    top.append(span(tr('分区图','Partition map'),'grid-title'),span(rows.length+tr(' 个区域',' regions'),'muted small'),span('','fill'))
    const simulate=btn('Layers',tr('预览流送来源与预算','Preview streaming sources and budget'),toggle,
        tr('流送模拟','Streaming'),'solid grid-simulate')
    top.append(simulate)
    if(g?.source&&typeof g.source==='string'&&file(join(folder,g.source))){
        top.append(btn('Box',tr('打开原场景','Open source scene'),()=>act.open(join(folder,g.source),'visual'),tr('原场景','Source scene'),'solid'))
        if(!demo)top.append(btn('Settings2',tr('调整分区','Edit partition'),()=>act.makeGrid(join(folder,g.source),world),tr('调整分区','Edit partition'),'solid'))
    }
    main.append(top,stage,aside,foot)
    host.replaceChildren(main)
    const map=gridMap(stage,rows,g,select)
    const pick=el('select','grid-picker fill')
    pick.setAttribute('aria-label',tr('选择区域','Select region'))
    rows.forEach((r,i)=>pick.add(new Option(fixed(i+1)+'   '+r.name,String(i))))
    pick.onchange=()=>select(pick.selectedIndex)
    const back=btn('ChevronLeft',tr('上一区域','Previous region'),()=>select(pick.selectedIndex-1))
    const next=btn('ChevronRight',tr('下一区域','Next region'),()=>select(pick.selectedIndex+1))
    const nav=el('div','row')
    nav.append(back,pick,next)
    const details=el('div','grid-body')
    aside.append(nav,details)
    tools.append(span(tr('当前区域','Current region'),'area'))
    if(g?.cells){
        tools.append(span(tr('近景','Near'),'near'),span(groups.size?'L1':tr('远景','Distant'),'far'))
        const tiers=new Set([...groups.values()].map(c=>c.tier))
        for(const tier of [...tiers].sort())tools.append(span('L'+tier,'depth'+tier))
        tools.append(span(tr('未载入','Unloaded'),'off'))
    }
    stage.append(bar(map),tools)
    const q=g?.totals
    if(q)foot.append(span(q.cells+tr(' 个单元',' cells')),span(q.proxies+tr(' 个远景模型',' distant models')+(q.savedLayers?tr('  ·  减少 ','  ·  Saved ')+q.savedLayers+tr(' 个引用',' references'):'')),
        q.original?span(tr('远景三角形  ','Distant triangles  ')+formatted(q.original)+' → '+formatted(q.distant),'fill truncate'):span('','fill'))
    else foot.append(span(tr('圆形区域  ·  点击圆心查看装入内容','Circular regions  ·  Select a center to see loaded content'),'fill'))
    foot.append(span('X →   Z ↓','muted'))
    function select(i){
        const row=rows[i]
        tab.gridChoice=i
        map.select(i)
        pick.selectedIndex=i
        back.disabled=i===0
        next.disabled=i===rows.length-1
        const set=row.layers.length,near=row.layers.filter(l=>!l.level.endsWith('_Proxy.tnm')).length
        const pos=el('div','grid-values')
        for(const [title,value] of [[tr('中心 X','Center X'),row.x],[tr('中心 Z','Center Z'),row.z],[tr('半径','Radius'),row.radius]]){
            const item=el('div')
            item.append(span(title,'muted'),el('b','',formatted(value)))
            pos.append(item)
        }
        const head=el('div','grid-heading row')
        const title=groups.size?cellLevels(groups,row.layers).size+tr(' 个单元 · ',' cells · ')+set+tr(' 层',' layers'):tr('当前载入','Loaded')
        head.append(span(title,'fill'),span(g?near+tr(' 近  ·  ',' near  ·  ')+(set-near)+tr(' 远',' far'):set+tr(' 层',' layers'),'muted small'))
        const list=el('div','grid-list')
        list.append(entry(base(row.level),tr('主','Main'),join(folder,row.level)))
        for(const l of row.layers){
            const far=l.level.endsWith('_Proxy.tnm')
            const group=groups.get(l.name)
            const tag=group?'L'+group.tier+' × '+group.cells.length:far?(groups.size?'L1':tr('远','Far')):tr('近','Near')
            const kind=group?'depth'+group.tier:far?'far':'near'
            list.append(entry(l.name,g?tag:tr('层','Tier'),join(folder,l.level),g?kind:''))
        }
        const assets=el('details','grid-assets')
        const total=row.files.reduce((s,key)=>s+(file(join(folder,key))?.size||0),0)
        assets.append(el('summary','',row.files.length+tr(' 个分区资源  ·  ',' partition assets  ·  ')+bytes(total)))
        assets.ontoggle=()=>{
            if(!assets.open||assets.children.length>1)return
            for(const path of row.files){
                const f=file(join(folder,path))
                assets.append(entry(base(path),f?bytes(f.size):tr('缺失','Missing'),join(folder,path)))
            }
        }
        details.replaceChildren(pos)
        if(world.carry?.length)details.append(carrySummary(world.carry))
        details.append(head,list,assets)
        if(!demo){
            const preview=btn('Camera',tr('渲染区域','Render region'),()=>render(tab,row,preview),tr('渲染区域','Render region'),'primary grid-capture')
            details.append(preview)
        }
    }
    const preview=sourcePreview(tab,rows,world,folder,map)
    aside.append(preview.root)
    function toggle(){
        const active=preview.root.hidden
        simulate.setAttribute('aria-pressed',active)
        nav.hidden=details.hidden=tools.hidden=active
        main.classList.toggle('simulating',active)
        preview.show(active,pick.selectedIndex)
        aside.scrollTop=0
    }
    select(clamp(tab.gridChoice||0,0,rows.length-1))
    if(preview.shown)toggle()
    return map.close
}

export function showGrid(tab,host){
    let dispose,timer
    function draw(){
        dispose?.()
        try{dispose=start(tab,host,checkedJSON(textOf(tab),tr('分区清单','World manifest')))}
        catch(e){host.replaceChildren(blank('FileJson',tr('分区文件需要修正','Repair the partition file'),e.message))}
    }
    tab.refreshGrid=()=>{clearTimeout(timer);timer=setTimeout(draw,200)}
    draw()
    return ()=>{delete tab.refreshGrid;clearTimeout(timer);dispose?.()}
}
on('change',t=>t.refreshGrid?.())
