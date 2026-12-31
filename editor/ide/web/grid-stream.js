import {tr,el,span,btn,file,join,stem,bytes,blob,clamp} from './core.js'
import {drawObservers,sourcePlan,sourceCost,sourceCode} from './grid-sources.js'

const previews=new WeakMap()
const number=i=>String(i+1).padStart(2,'0')
const place=({x,z},primary)=>({x,z,vx:0,vz:0,priority:primary?128:64,activate:primary})

/** Keep the simulation separate from the project. It starts with an empty cache and
 * no active region. The author can export the configured observers as a Bid helper. */
export function sourcePreview(tab,rows,world,folder,map){
    /** Asset refresh replaces the panel while a user may be changing observers.
     * Keep mode, selection and positions together for the lifetime of the tab.
     */
    const state=previews.get(tab)??{sources:[],selected:0,shown:false}
    previews.set(tab,state)
    const {sources}=state
    const root=el('div','stream-preview stack')
    const group=el('div','row stream-controls'),selector=el('select','stream-source fill')
    const inputs=el('div','stream-inputs'),output=el('div','stream-result stack')
    const hint=span(tr('点地图放置来源，线段表示预测方向。','Click to place a source. Lines show projected motion.'),'small muted')
    const fields={},budget=(world.budget_kib??32768)*1024,horizon=world.lookahead??2
    let index=state.selected
    selector.setAttribute('aria-label',tr('选择流送来源','Select streaming source'))
    selector.onchange=()=>choose(selector.selectedIndex)
    const add=btn('Plus',tr('添加流送来源','Add streaming source'),()=>{
        const row=rows.find(r=>!sources.some(s=>s.x===r.x&&s.z===r.z))||rows[0]
        sources.push(place(row,false))
        choose(sources.length-1)
    })
    const remove=btn('Minus',tr('删除流送来源','Remove streaming source'),()=>{
        sources.splice(index,1)
        choose(Math.min(index,sources.length-1))
    })
    group.append(selector,add,remove)
    for(const [key,title] of [['x','X'],['z','Z'],['vx',tr('速度 X','Velocity X')],['vz',tr('速度 Z','Velocity Z')],
        ['priority',tr('优先级','Priority')]]){
        const field=el('label','stack small muted'),control=el('input','stream-'+key)
        control.type='number'
        const rank=key==='priority'
        control.min=rank?0:-1e9;control.max=rank?255:1e9;control.step=rank?1:'any'
        control.oninput=()=>{
            if(control.validity.valid&&Number.isFinite(control.valueAsNumber)){
                sources[index][key]=control.valueAsNumber
                update()
            }
        }
        control.onchange=()=>{control.value=sources[index][key]}
        field.append(span(title),control)
        fields[key]=control
        inputs.append(field)
    }
    const active=el('input','stream-activate'),toggle=el('label','row small stream-flag')
    active.type='checkbox'
    active.onchange=()=>{sources[index].activate=active.checked;update()}
    toggle.append(active,span(tr('可激活','Activate')))
    inputs.append(toggle)
    const save=btn('Download',tr('导出来源初始位置和速度','Export source positions and velocities'),()=>{
        blob(sourceCode(sources),stem(tab.path)+'-sources.bid')
    },tr('导出 Bid','Export Bid'),'solid stream-save',14)
    root.append(group,hint,inputs,output,save)
    root.hidden=true
    function choose(i){
        if(!sources[i])return
        index=i
        state.selected=i
        selector.replaceChildren(...sources.map((s,k)=>new Option(
            tr('来源 ','Source ')+number(k)+'   ·   '+(s.activate?tr('激活','Activate'):tr('预取','Prefetch')),k)))
        selector.selectedIndex=index
        add.disabled=sources.length>=16
        remove.disabled=sources.length===1
        for(const [key,input] of Object.entries(fields))input.value=sources[i][key]
        active.checked=sources[i].activate
        update()
    }
    function update(){
        const item=sources[index]
        selector.options[index].text=tr('来源 ','Source ')+number(index)+'   ·   '+
            (item.activate?tr('激活','Activate'):tr('预取','Prefetch'))
        if(!Number.isFinite(horizon)||horizon<0||horizon>60||!Number.isFinite(budget)||budget<65536||budget>536870912){
            output.textContent=tr('请检查分区预算和预测时长','Check the budget and lookahead settings')
            return
        }
        const plan=sourcePlan(rows,sources,horizon)
        const {queue,points,focus,lead}=plan,p=points[index]
        const cost=sourceCost(rows,queue,key=>file(join(folder,key))?.size)
        const name=i=>rows[i]?.name??'—'
        const path=span(name(p.at)+'   →   '+name(p.ahead)+'   ·   '+horizon+' s','stream-route')
        const values=el('div','stream-values')
        for(const [title,value] of [[tr('激活','Active'),name(focus)],[tr('首选预取','Next'),name(lead)]]){
            const field=el('div','stack')
            field.append(span(title,'small muted'),span(value,'truncate'))
            values.append(field)
        }
        const meter=el('progress','stream-meter')
        meter.max=budget;meter.value=cost.total
        meter.classList.toggle('over',cost.total>budget)
        const total=span(tr('去重后 ','Unique ')+bytes(cost.total)+' / '+bytes(budget),'mono small')
        const summary=span(queue.length+tr(' 个区域 · ',' regions · ')+cost.files+tr(' 个文件 · ',' files · ')+
            cost.blocks+tr(' 块',' blocks'),'small muted')
        output.replaceChildren(path,values,total,meter,summary)
        if(cost.missing)output.append(span(cost.missing+tr(' 个文件大小未知',' file sizes unknown'),'small grid-warning'))
        if(cost.total>budget)output.append(span(tr('超出编码缓存，低优先级文件会推迟读取','Encoded budget exceeded. Lower priorities may wait.'),'small grid-warning'))
        const order=el('div','stream-order')
        for(const i of queue){
            const kind=i===focus?'focus':i===lead?'lead':''
            order.append(span(number(i)+' '+name(i),'truncate '+kind))
        }
        output.append(order)
        map.preview({draw:(...args)=>drawObservers(...args,rows,plan,index),move(x,z){
            item.x=clamp(+x.toFixed(3),-1e9,1e9)
            item.z=clamp(+z.toFixed(3),-1e9,1e9)
            choose(index)
        },step:d=>choose(clamp(index+d,0,sources.length-1))})
    }
    return {root,get shown(){return state.shown},show(enabled,selected){
        state.shown=enabled
        root.hidden=!enabled
        if(!enabled)return map.preview(null)
        if(!sources.length)sources.push(place(rows[selected],true))
        choose(index)
    }}
}
