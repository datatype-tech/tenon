import {tr,el,span,btn} from './core.js'
import {keyBuses,params,types} from './processor-types.js'
import {buses} from './timeline-format.js'

const no=i=>String(i).padStart(2,'0')
const label=(rows,i)=>i===0?tr('原声','Dry'):types[rows[i-1][0]][0]

export function choice(name,items,value,change){
    const list=el('select')
    list.setAttribute('aria-label',name)
    for(const [v,t] of items)list.add(new Option(t,v))
    list.value=value
    list.onchange=()=>change(list.value)
    return list
}

/** Removing an insert routes all consumers to its primary input and keeps links one-based. */
export function removeNode(rows,i){
    const [old]=rows.splice(i,1)
    for(const row of rows)for(let k=1;k<(row[0]==='blend'?3:2);k++){
        if(row[k]===i+1)row[k]=old[1]
        else if(row[k]>i+1)row[k]--
    }
}

function wire(root,src,y,x,selected){
    const path=document.createElementNS(root.namespaceURI,'path')
    const start=src*58+28
    path.setAttribute('d','M56 '+start+' H'+(x+6)+' Q'+x+' '+start+' '+x+' '+(start+6)+
        ' V'+(y-6)+' Q'+x+' '+y+' '+(x+6)+' '+y+' H56')
    path.classList.toggle('chosen',selected)
    root.append(path)
}

/** Paths follow the actual input indices, including the dry branch of a parallel mix. */
export function drawRack(host,rows,index,select){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('height',String((rows.length+1)*58))
    svg.setAttribute('width','60')
    svg.setAttribute('aria-hidden','true')
    const stack=el('div','processor-stack')
    const input=el('div','processor-item row')
    input.append(span('00'),span(tr('原声','Dry'),'fill'),span('IN'))
    stack.append(svg,input)
    rows.forEach(([op,a,b],i)=>{
        const parallel=op==='blend',y=(i+1)*58+28
        wire(svg,a,y-(parallel?6:0),Math.max(16,40-6*(i-a)),index===i)
        if(parallel)wire(svg,b,y+6,Math.max(9,33-6*(i-b)),index===i)
        const name=label(rows,i+1)
        const cell=btn('',name+' · '+(i+1),()=>select(i),'','processor-item')
        cell.append(span(no(i+1)),span(name,'fill truncate'),span(parallel?no(a)+' + '+no(b):no(a)))
        cell.dataset.processor=i
        cell.setAttribute('aria-pressed',String(i===index))
        if(i===rows.length-1)cell.classList.add('output')
        stack.append(cell)
    })
    host.replaceChildren(stack)
}

function slider(spec,row,index,change){
    const [name,unit,min,max,,step]=spec,factor=unit==='%'?100:1
    const field=el('label','processor-param')
    const number=el('input'),range=el('input'),log=unit==='Hz'
    number.type='number'
    number.min=min*factor
    number.max=max*factor
    number.step='any'
    number.value=+(row[index]*factor).toFixed(6)
    number.setAttribute('aria-label',name)
    range.type='range'
    range.min=log?Math.log(min):min
    range.max=log?Math.log(max):max
    range.step=log?'any':step
    range.value=log?Math.log(row[index]):row[index]
    range.setAttribute('aria-label',name+tr('滑块',' slider'))
    range.oninput=()=>{
        const v=log?Math.round(Math.exp(+range.value)):+range.value
        number.value=+(v*factor).toFixed(6)
        row[index]=v
        change()
    }
    number.oninput=()=>{
        const v=number.valueAsNumber/factor
        row[index]=v
        if(v>=min&&v<=max)range.value=log?Math.log(v):v
        change()
    }
    field.append(span(name),range,number,span(unit,'muted'))
    return field
}

export function parameters(host,rows,i,changed,remove,bus){
    host.replaceChildren()
    const row=rows[i]
    if(!row){
        host.append(span(tr('原声直通','Bypass'),'processor-heading'),span(tr('选择预设或添加处理节点。','Choose a preset or add a processor.'),'muted'))
        return
    }
    const op=row[0],first=params(op),top=el('div','row')
    top.append(span(no(i+1)+'   '+types[op][0],'fill processor-heading'),
        btn('Trash2',tr('移除处理节点','Remove processor'),remove,'','square danger'))
    host.append(top)
    const links=el('div','row processor-links')
    for(let k=1;k<first;k++){
        if(k===2&&op==='duck'){
            const name=tr('侧链','Key')
            const keys=keyBuses.filter(key=>key!==bus).map(key=>[key,buses[key][0]])
            links.append(span(name,'muted'),choice(name,keys,row[k],v=>{row[k]=v;changed(true)}))
            continue
        }
        const options=Array.from({length:i+1},(_,j)=>[j,no(j)+'   '+label(rows,j)])
        const name=k===1?tr('输入 A','Input A'):tr('输入 B','Input B')
        links.append(span(name,'muted'),choice(name,options,row[k],v=>{row[k]=+v;changed(true)}))
    }
    host.append(links)
    types[op].slice(1).forEach((spec,n)=>host.append(slider(spec,row,n+first,changed)))
}
