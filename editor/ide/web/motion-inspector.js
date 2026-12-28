import {el,btn,span,input,guard,phone} from './core.js'
import {operators} from './motion-rules.js'
import {addState,mutate,remove,title} from './motion-data.js'

function choice(list,value){
    const menu=el('select')
    for(const item of list){
        const [id,label]=Array.isArray(item)?item:[item,item]
        menu.add(new Option(label,id))
    }
    menu.value=value
    return menu
}
function numeric(val,min=-1e30,max=1e30){
    const field=input('',val,'number')
    Object.assign(field,{step:'any',min,max,required:true})
    return field
}
function row(box,title,name,control){
    const label=el('label','field')
    control.name='motion-'+name
    control.setAttribute('aria-label',title)
    label.append(span(title),control)
    box.append(label)
    return label
}
function submit(box,title,fn) {
    const apply=btn('Check',title,null,title,'solid',14)
    apply.id='apply-motion';apply.type='submit'
    box.onsubmit=e=>{e.preventDefault();guard(fn)()}
    box.append(apply)
}
function stateFields(view,box,s,index) {
    const name=input('状态名',s.name)
    name.required=true
    const names=view.mesh?.clips.map(c=>c.name)||[]
    if(names.length&&!names.includes(s.clip))names.unshift(s.clip)
    const clip=names.length?choice(names,s.clip):input('片段名',s.clip)
    clip.required=true
    const speed=numeric(s.speed,0,100),loop=el('input')
    loop.type='checkbox';loop.checked=s.loop
    row(box,'状态名','name',name)
    row(box,'片段','clip',clip)
    row(box,'倍速','speed',speed)
    row(box,'循环','loop',loop)
    const note=span('','small muted')
    clip.onchange=()=>{
        const c=view.mesh?.clips.find(n=>n.name===clip.value)
        note.textContent=c?'原始时长 '+c.duration.toFixed(3)+' 秒':view.mesh?'模型缺少该片段':'可绑定模型选择片段'
        note.classList.toggle('error',!!view.mesh&&!c)
    }
    clip.onchange()
    box.append(note)
    submit(box,'应用状态',()=>mutate(view,g=>{
        const label=name.value.trim()
        Object.assign(g.states[index],{name:label,clip:clip.value,speed:+speed.value,loop:loop.checked})
        if(g.entry===s.name)g.entry=label
        for(const edge of g.transitions)for(const key of ['from','to'])if(edge[key]===s.name)edge[key]=label
    }))
    const entry=btn('Play','设为入口状态',()=>mutate(view,g=>{g.entry=s.name}),
        s.name===view.data.entry?'当前入口':'设为入口','solid',14)
    entry.disabled=s.name===view.data.entry
    const line=el('div','row wrapping')
    line.append(entry,btn('CopyPlus','复制状态',()=>addState(view,true),'复制','solid',14))
    box.after(line)
}
function edgeFields(view,box,e,index) {
    const names=view.data.states.map(s=>s.name)
    const from=choice([['*','任意状态'],...names],e.from),to=choice(names,e.to)
    const condition=choice([['always','自动'],['event','触发事件'],...operators.slice(2)],e.test)
    const signal=input('信号名',e.input??''),value=numeric(e.value??0)
    const exit=numeric(e.exit,0,1),fade=numeric(e.fade,0,60)
    row(box,'起点','from',from)
    row(box,'终点','to',to)
    row(box,'条件','test',condition)
    const signalRow=row(box,'信号','signal',signal),valueRow=row(box,'阈值','value',value)
    row(box,'退出比例','exit',exit)
    row(box,'混合秒数','fade',fade)
    condition.onchange=()=>{
        signalRow.hidden=signal.disabled=condition.value==='always'
        valueRow.hidden=value.disabled=signal.disabled||condition.value==='event'
        signal.required=!signal.disabled
    }
    condition.onchange()
    submit(box,'应用过渡',()=>mutate(view,g=>{
        const edge={from:from.value,to:to.value,test:condition.value,exit:+exit.value,fade:+fade.value}
        if(!signal.disabled)edge.input=signal.value.trim()
        if(!value.disabled)edge.value=+value.value
        g.transitions[index]=edge
    }))
    const actions=el('div','row wrapping')
    for(const dir of [-1,1]){
        const j=index+dir,action=dir>0?'降低优先级':'提高优先级'
        const b=btn(dir>0?'ArrowDown':'ArrowUp',action,()=>mutate(view,g=>{
            const a=g.transitions
            const item=a[index]
            a[index]=a[j];a[j]=item
            return {kind:'edge',index:j}
        }),dir>0?'下移':'上移','solid',14)
        b.disabled=j<0||j>=view.data.transitions.length
        actions.append(b)
    }
    box.after(actions)
}

export function motionFields(root,view,group,heading){
    const {index,kind}=view.tab.motionPick
    const state=kind==='state',g=view.data,selected=state?g.states[index]:g.transitions[index]
    heading(root,state?'Activity':'GitBranch',state?selected.name:'过渡 '+(index+1),
        state?'动画状态':(selected.from==='*'?'任意状态':selected.from)+' → '+selected.to)
    const settings=group(root,'SlidersHorizontal',state?'播放设置':'过渡条件')
    const box=el('form','machine-fields stack')
    settings.append(box)
    if(state)stateFields(view,box,selected,index)
    else edgeFields(view,box,selected,index)
    const label=state?'删除状态':'删除过渡'
    const trash=btn('Trash2',label,()=>remove(view),label,'danger',14)
    trash.disabled=state&&g.states.length<2
    settings.append(trash)
    if(!state)return
    const linked=g.transitions.map((e,i)=>({e,i})).filter(({e})=>[e.from,e.to].includes(selected.name)||e.from==='*')
    const edges=group(root,'GitBranch','相关过渡',String(linked.length))
    edges.append(btn('Plus','从这里创建过渡',()=>{
        if(phone())view.closeInspector()
        view.linking(selected.name)
    },'新建过渡','solid',14))
    for(const {e,i} of linked){
        const link=btn('ArrowRight',title(e),()=>view.pick('edge',i),
            (e.from==='*'?'任意':e.from)+' → '+e.to,'asset-link',14)
        edges.append(link)
    }
}
