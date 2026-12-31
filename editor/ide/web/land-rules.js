import {tr,$,btn,el,span} from './core.js'
import {panel} from './dialogs.js'
import {rules} from './land-filter.js'
import {newRule,inspect,dropdown} from './land-rule-fields.js'
import {drawRules} from './land-rule-graph.js'
import {makeMap} from './land-rule-map.js'

function preset(type,v){
    const {low,high,span}=v.gridData
    const round=x=>+x.toFixed(3)
    const h=high-low
    const material=v.data.surface?.layers?.[0]?.name
    const nodes={
        forest:[
            {id:'Noise',op:'noise',scale:round(span*.18),seed:83},
            {id:'Height',op:'height',low:round(low+h*.18),high:round(high-h*.2),fade:round(h*.16)},
            {id:'Slope',op:'slope',low:0,high:26,fade:13},
            {id:'Site',op:'multiply',a:'Height',b:'Slope'},
            {id:'Pines',op:'multiply',a:'Noise',b:'Site'}
        ],
        rock:[
            {id:'Summit',op:'height',low:round(low+h*.69),high:round(high),fade:round(h*.22)},
            {id:'Cliff',op:'slope',low:32,high:90,fade:12},
            {id:'Rock',op:'max',a:'Cliff',b:'Summit'}
        ],
        coat:[{id:'Coat',op:'material',name:material}],
        clear:[]
    }[type]
    return {nodes,output:nodes.at(-1)?.id??''}
}

function samplePanel(){
    const map=el('section','rule-map'),canvas=el('canvas')
    canvas.setAttribute('aria-label',tr('地形散布权重图','Terrain scatter weights'))
    const legend=el('div','row rule-legend')
    legend.append(span('0'),el('i','fill'),span('1'))
    const count=span('','rule-count')
    const mode=dropdown(tr('预览范围','Preview range'),[['',tr('最终密度','Final density')],['selected',tr('选中节点','Selected node')]],'',()=>{})
    map.append(mode,canvas,legend,span(tr('●  白点为最终实例','●  White dots show final positions'),'small muted'),count)
    return {map,canvas,mode,count}
}

/** Edit a private draft against the current terrain. Commit a single undoable change. */
export async function editRules(v){
    const {data,index,source}=v,row=data.scatter[index]
    let graph=structuredClone(row.filter??{nodes:[],output:''})
    let selected=graph.output,frame=0
    const root=el('div','rule-work'),header=el('div','row rule-bar'),columns=el('div','rule-layout')
    const left=el('section','rule-tree'),view=el('div','rule-view'),box=el('section','rule-fields')
    const status=span('','rule-status'),tools=el('div','row rule-tools')
    status.setAttribute('role','status')
    const {map,canvas,mode,count}=samplePanel()
    const render=makeMap(v.gridData,canvas)
    const presets=[['forest',tr('林间空地','Forest clearing')],['rock',tr('山脊岩石','Rocky ridge')],['coat',tr('材质层','Surface layer')],['clear',tr('清空','Clear')]]
    header.append(span(tr('预设','Preset'),'muted'))
    for(const [key,label] of presets){
        const b=btn('',tr('预设 · ','Preset · ')+label,()=>{graph=preset(key,v);refresh(graph.output)},label,'solid')
        b.dataset.preset=key
        b.disabled=key==='coat'&&!data.surface?.layers?.length
        if(b.disabled)b.title=tr('请先添加地表材质层','Add a surface layer first')
        header.append(b)
    }
    const total=span('','muted')
    header.append(span('','fill'),total)
    const kinds=Object.entries(rules).map(([k,[text]])=>[k,text,k==='material'&&!data.surface?.layers?.length])
    const kind=dropdown(tr('添加节点类型','New node type'),kinds,'noise',()=>{})
    const add=btn('Plus',tr('添加规则节点','Add rule node'),()=>{
        let i=1
        while(graph.nodes.some(n=>n.id==='Node'+i))i++
        const node=newRule(kind.value,'Node'+i,v,graph,selected)
        graph.nodes.push(node)
        if(!graph.output)graph.output=node.id
        refresh(node.id,true)
    },tr('添加','Add'),'solid')
    const output=el('div','row rule-output')
    tools.append(kind,add,span('','fill'),output)
    left.append(tools,view,status)
    columns.append(left,box,map)
    root.append(header,columns)
    const done=panel(tr('散布规则  /  ','Scatter rules  /  ')+row.name,root,[['',tr('取消','Cancel')],['apply',tr('应用规则','Apply rules'),'primary','Check']],'land-rules')
    const apply=$('modal').querySelector('[data-answer=apply]')
    function update(id){
        selected=id
        cancelAnimationFrame(frame)
        apply.disabled=true
        frame=requestAnimationFrame(()=>{
            const filter=graph.nodes.length?graph:undefined
            const draft={...data,scatter:data.scatter.slice()}
            draft.scatter[index]={...row,filter}
            total.textContent=graph.nodes.length+tr(' / 24 节点',' / 24 nodes')
            add.disabled=graph.nodes.length>=24
            drawRules(view,graph,id,refresh)
            const ids=graph.nodes.map(n=>[n.id,n.id])
            const target=dropdown(tr('输出节点','Output node'),ids,graph.output,key=>{graph.output=key;refresh(key,true)})
            target.disabled=!filter
            output.replaceChildren(span(tr('输出','Output'),'muted'),target)
            mode.disabled=!filter
            try{
                if(box.querySelector('input:invalid'))throw Error(tr('请检查节点名称或输入值','Check node names and input values'))
                const accepted=render(draft,index,mode.value?id:null)
                count.textContent=accepted+' / '+row.count+tr(' 个实例',' instances')
                canvas.hidden=false
                status.textContent=filter?tr('选择节点编辑属性，输入 A 和 B 控制连线。','Select a node to edit it. Use A and B to connect inputs.'):tr('应用后将使用原有的地形散布设置。','Apply to keep the existing terrain placement settings.')
                status.classList.remove('bad')
                apply.disabled=false
            }catch(error){
                status.textContent=error.message
                status.classList.add('bad')
                count.textContent=tr('预览暂停','Preview paused')
                canvas.hidden=true
            }
        })
    }
    function refresh(id,focus=false){
        const n=graph.nodes.find(x=>x.id===id)
        inspect(box,graph,n,v,update,refresh,()=>{
            graph.nodes.splice(graph.nodes.indexOf(n),1)
            if(graph.output===id)graph.output=graph.nodes.at(-1)?.id??''
            refresh(graph.output)
        })
        update(id)
        if(focus)requestAnimationFrame(()=>view.querySelector('[aria-pressed=true]')?.scrollIntoView({
            block:'nearest',inline:'nearest'}))
    }
    const mobile=matchMedia('(max-width:540px)')
    const redraw=()=>update(selected)
    mobile.addEventListener('change',redraw)
    mode.onchange=redraw
    refresh(selected)
    const action=await done
    mobile.removeEventListener('change',redraw)
    cancelAnimationFrame(frame)
    if(action!=='apply'||apply.disabled)return
    if(v.source!==source||v.data!==data)throw Error(tr('地形已更改，请重新打开规则图','Terrain changed. Reopen the rule graph'))
    v.change(d=>{
        if(graph.nodes.length)d.scatter[index].filter=graph
        else delete d.scatter[index].filter
        return ['scatter',index]
    })
}
