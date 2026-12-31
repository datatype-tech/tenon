import {tr,el,span,btn,guard,clamp} from './core.js'
import {key,insert} from './timeline-keys.js'
import {choice,instant} from './timeline-format.js'
import {canEase,channelsFor,ease,incoming,splitValue} from './timeline-sample.js'
import {curvesOf,paint,bounds,brief,ink} from './timeline-plot.js'
import {wire} from './timeline-drag.js'

function options(input,pairs,value){
    input.replaceChildren(...pairs.map(([val,label])=>new Option(label,val)))
    input.value=value;input.title=input.selectedOptions[0]?.text||''
}
function selector(label,id){
    const node=el('select')
    node.setAttribute('aria-label',label)
    node.id=id
    return node
}
export function graph(view,roll){
    const {tab}=view
    const host=el('div','cut-graph stack'),bar=el('div','curve-bar row')
    const wrap=el('div','curve-window scroller fill')
    const tracks=selector(tr('曲线轨道','Curve track'),'curve-lane'),fields=selector(tr('曲线通道','Channel'),'curve-channel')
    const axes=el('div','curve-axes row'),mode=selector(tr('到达此帧时的插值','Interpolation into this keyframe'),'curve-ease')
    const values=span('','curve-values'),bubble=span('','curve-tip')
    const plot=document.createElementNS('http://www.w3.org/2000/svg','svg')
    const toggle=btn('Activity',tr('在曲线与轨道间切换','Switch between curves and tracks'),()=>switchTo(!tab.curveOpen),tr('曲线','Curves'),'solid',14)
    const add=btn('Plus',tr('按播放头插入采样值','Insert sampled value at playhead'),addAtTime,'','tiny',15)
    let state,zoom=1
    function switchTo(on){
        tab.curveOpen=on
        refresh()
    }
    function addAtTime(){
        const t=view.time,lane=state.lane
        const current=lane.rows.findIndex(k=>Math.abs(k[0]-t)<1e-7)
        if(current>=0)return view.pick(lane,current,true)
        view.apply(g=>{
            const draft=view.find(g,lane.id)
            return insert(g,draft,splitValue(draft,t))
        })
    }
    function render(config=state){
        if(host.hidden||!config||!plot.clientWidth||!view.data)return
        const width=plot.clientWidth,height=plot.clientHeight
        config.box=paint(plot,config,width,height)
        values.textContent=brief(config.box.show(view.time))
    }
    function preview(sets,active,row,control){
        const temp={...state,sets,active}
        render(temp)
        const value=sets[state.axis][active].v
        const k=control*2
        temp.box.show(row[0])
        values.textContent=brief(value)
        bubble.textContent=control<0?brief(row[0])+' s    '+brief(value):
            'P'+(control+1)+'   '+brief(row[3][k])+' , '+brief(row[3][k+1])
        bubble.hidden=false
    }
    const drag=wire(plot,view,{get:()=>state,preview,refresh})
    function refresh(){
        bubble.hidden=true
        const all=view.data?view.lanes.filter(l=>instant.has(l.kind)&&l.rows.length):[]
        toggle.disabled=!all.length
        const open=tab.curveOpen&&all.length
        roll.hidden=!view.data||!!open
        host.hidden=!open
        toggle.setAttribute('aria-pressed',!!open)
        if(!open){state=null;return}
        const lane=all.find(l=>l.id===tab.cutPick?.id)||all.find(l=>l.id===tab.curveLane)||all[0]
        const active=lane.id===tab.cutPick?.id?tab.cutPick.index:-1
        tab.curveLane=lane.id
        const choices=channelsFor(lane)
        const channel=choices.find(c=>c.slot===tab.curveSlots?.[lane.id])||choices[0]
        const axis=channel.axes?tab.curveAxis||0:0
        const sets=curvesOf(lane,channel)
        state={lane,active,axis,channel,sets,range:bounds(sets,channel),duration:view.data.duration,pick:tab.cutPick}
        options(tracks,all.map(l=>[l.id,l.title]),lane.id)
        options(fields,choices.map(c=>[c.slot,c.name]),channel.slot)
        fields.hidden=choices.length===1
        axes.replaceChildren(...Array.from(channel.axes,(part,i)=>{
            const b=btn(null,tr('选择 ','Select ')+part+tr(' 分量',' component'),()=>{tab.curveAxis=i;refresh()},part,'tiny')
            b.style.color=ink[i]
            b.setAttribute('aria-pressed',i===axis)
            return b
        }))
        const modes=canEase(lane)?choice:choice.filter(([id])=>id==='step'||id===(lane.kind==='camera'?'cubic':'smooth'))
        mode.disabled=active<=0
        options(mode,mode.disabled?[['',tr('插值','Interpolation')]]:modes,mode.disabled?'':incoming(lane.kind,lane.rows[active]))
        if(mode.disabled)mode.title=tr('选中第二个或之后的关键帧即可更改插值','Select the second keyframe or later to change interpolation.')
        render()
    }
    function show(t){
        if(host.hidden||!state)return
        if(state.pick!==tab.cutPick)refresh()
        if(state?.box)values.textContent=brief(state.box.show(t))
    }
    function scale(by){
        const cursor=()=>plot.querySelector('.curve-head')?.getBoundingClientRect().x||0
        const before=cursor()
        zoom=by?clamp(zoom*by,1,32):1
        plot.style.width=zoom*100+'%'
        render()
        wrap.scrollLeft+=cursor()-before
    }
    mode.onchange=guard(()=>{
        const {lane,active}=state
        const value=mode.value
        try{
            view.apply(g=>{
                const track=view.find(g,lane.id)
                ease(track,active,value)
                return key(track,active)
            })
        }finally{refresh()}
    })
    tracks.onchange=()=>{
        const lane=view.lanes.find(l=>l.id===tracks.value)
        const i=lane.rows.reduce((best,r,n)=>Math.abs(r[0]-view.time)<Math.abs(lane.rows[best][0]-view.time)?n:best,0)
        view.pick(lane,i,false)
    }
    fields.onchange=()=>{(tab.curveSlots??={})[state.lane.id]=+fields.value;refresh()}
    host.hidden=bubble.hidden=true
    toggle.id='cut-graph';add.id='curve-add'
    bar.append(tracks,fields,axes,mode,el('i','fill'),values,add)
    wrap.tabIndex=0;wrap.setAttribute('aria-label',tr('拖动关键帧改值，Alt 锁定时间，Ctrl 锁定数值，Shift 精细调节','Drag to adjust. Alt locks time, Ctrl locks value and Shift fine-tunes.'))
    wrap.append(plot);host.append(bar,wrap,bubble)
    const observer=new ResizeObserver(()=>{drag.cancel();render()})
    observer.observe(plot)
    return {host,toggle,show,refresh,scale:by=>!host.hidden&&scale(by),dispose(){drag.dispose();observer.disconnect()}}
}
