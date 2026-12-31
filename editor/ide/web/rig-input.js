import {el,span,input,guard} from './core.js'
import {rounded} from './rig-data.js'

function row(box,title,node){
    const label=el('label','row rig-field')
    label.append(span(title,'truncate'),node)
    box.append(label)
    return node
}
export function options(entries,selected){
    const list=el('select','fill')
    for(const e of entries){
        const [k,v]=Array.isArray(e)?e:[e,e]
        list.add(new Option(v,k))
    }
    list.value=String(selected??'')
    return list
}
export function choice(box,title,items,selected,run){
    const list=options(items,selected)
    list.setAttribute('aria-label',title)
    list.onchange=guard(()=>{
        try{run(list.value)}catch(e){list.value=selected;throw e}
    })
    return row(box,title,list)
}
export function field(box,title,value,run,limits){
    const n=!!limits
    const node=input(title,n&&Math.abs(value)>=.00001?rounded(value):value,n?'number':'text')
    node.className='fill'
    if(n)[node.min,node.max,node.step]=limits
    node.onchange=guard(()=>{
        if(!node.reportValidity()||!node.value.trim()){node.value=value;return}
        const next=n?node.valueAsNumber:node.value.trim()
        try{run(next)}catch(e){node.value=value;throw e}
    })
    return row(box,title,node)
}
export function axes(box,label,value,run,limits=[-1e8,1e8,'any']){
    const head=el('div','rig-axes row')
    for(const [i,key] of ['X','Y','Z'].entries()){
        const n=field(head,key,value[i],x=>{
            const p=[...value];p[i]=x;run(p)
        },limits)
        n.setAttribute('aria-label',label+' '+key)
        n.title=label+' '+key
    }
    box.append(span(label,'small muted'),head)
}
export function toggle(box,title,state,run){
    const button=input(title,'','checkbox')
    button.checked=state
    button.onchange=guard(()=>{
        try{run(button.checked)}catch(e){button.checked=state;throw e}
    })
    return row(box,title,button)
}
export function weight(box,label,w,run){
    const wrap=el('div','row fill')
    const range=input(label,'','range'),value=el('output','mono')
    range.min=0;range.max=1;range.step=.01;range.value=w;range.className='fill'
    range.oninput=()=>{value.textContent=Math.round(+range.value*100)+'%'}
    range.onchange=guard(()=>run(range.valueAsNumber))
    range.oninput()
    wrap.append(range,value)
    row(box,label,wrap)
    return range
}
