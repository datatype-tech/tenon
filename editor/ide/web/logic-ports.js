import {tr,el,span,btn,icon} from './core.js'
import {operations,entry,types} from './logic-data.js'
import {expression} from './logic-edit.js'
import {pure,split,calculations,compatible} from './logic-operations.js'
import {valueText,valuePins} from './logic-values.js'
import {byName,cardHeight,upstream} from './logic-wire-edit.js'

const glyphs={function:'SquareFunction',call:'SquareCode',return:'Undo2',event:'Zap',wait:'Timer',
    branch:'GitBranch',if:'GitBranch',show:'Eye',place:'Move3d',surface:'Palette',variant:'SwatchBook',texture:'Image',command:'Gamepad2',math:'SquareFunction'}
const dataY=(n,i)=>pure(n)?46+22*i:68+(i?5+22*i:0)
const outputY=n=>49+22*n.operands.length

/** Display the original positional parameter and a compact signature on function calls. */
function signature(node,n,ids,text,detailed){
    const fn=n.op==='call'?ids.get(n.key):n
    if(!fn.params?.length)return
    const values=fn.params.map(p=>{
        if(n===fn)return p.key
        const arg=n.args?.find(a=>a.key===p.key)
        return p.key+'='+valueText(arg??p)
    })
    const detail=span(values.join(' · '),'mono truncate logic-pin-label')
    detail.title=values.join(', ')
    text.textContent=n===fn?n.key+' +'+values.length+' → '+types[fn.output??'number']:
        n.field+' ← '+n.key+'('+valueText(n)+')'
    if(detailed&&fn!==n)return
    node.classList.add('logic-with-pins')
    node.append(detail)
}

function control(node,n,v){
    if(!entry(n)){
        const input=btn(null,tr('连入 ','Connect to ')+n.id,()=>v.connect(n.id),'','logic-port in')
        input.disabled=!v.tab.editable
        node.append(input)
    }
    for(const edge of split(n)?['next','otherwise']:n.op==='return'?[]:['next']){
        const label=split(n)?(edge==='next'?tr('真','True'):tr('假','False')):tr('输出','Output')
        const port=btn(null,n.id+' '+label+tr(' · 点击后选择目标节点',' · Click to choose the target'),()=>v.link(n.id,edge),'','logic-port out')
        port.dataset.edge=edge
        port.disabled=!v.tab.editable
        if(split(n))port.append(span(label))
        node.append(port)
    }
}

function data(node,n,v,ids,pins){
    const fn=n.op==='call'&&ids.get(n.key)
    for(const [i,pin] of pins.entries()){
        const y=dataY(n,i)
        const title=n.id+' · '+pin.label+' · '+(types[pin.type]||tr('任意','Any'))
        const input=btn(null,title,()=>v.connect(n.id,pin.slot),'','logic-port data-in')
        input.setAttribute('aria-label',title)
        input.dataset.slot=pin.slot
        input.dataset.type=pin.type
        input.disabled=!v.tab.editable
        input.style.top=(y-10)+'px'
        node.append(input)
        if(!pure(n)&&!i)continue
        const binding=pin.row||fn.params[i-1]
        const label=span(pin.label+'  ·  '+valueText(binding),'logic-value-label mono truncate')
        label.title=label.textContent
        label.style.top=(y-10)+'px'
        node.append(label)
    }
    if(!pure(n))return
    const kind=calculations[n.key].out
    const port=btn(null,n.id+' '+types[kind]+tr(' · 输出数值',' · Data out'),()=>v.link(n.id,'data'),'','logic-port out data-out')
    port.dataset.edge='data'
    port.dataset.type=kind
    port.disabled=!v.tab.editable
    port.style.top=(outputY(n)-10)+'px'
    const result=span(types[kind],'logic-value-result truncate')
    result.dataset.type=kind
    node.append(port,result)
}

/** Build connector metadata once per redraw so a drag only moves endpoints. */
export function ports(v){
    const ids=byName(v.data.nodes),show=v.shown.some(pure)
    const all=new Map()
    function populate(card,n){
        const {node}=card
        const title=btn(null,n.id+tr(' · 编辑属性',' · Edit properties'),()=>v.select(n.id),'','logic-title')
        const label=pure(n)?calculations[n.key].label:operations[n.op]
        title.append(icon(glyphs[n.op]||'Variable',14),span(label,'truncate'),span(n.id,'mono truncate fill'))
        node.append(title)
        card.height=cardHeight(n,ids,show)
        node.style.height=card.height+'px'
        if(!pure(n)){
            const text=el('code','truncate',expression(n))
            text.title=text.textContent
            node.append(text)
            if(n.op==='call'||n.op==='function')signature(node,n,ids,text,show)
            control(node,n,v)
        }
        const pins=show?valuePins(n,ids):[]
        if(show)data(node,n,v,ids,pins)
        all.set(n,pins)
    }
    function lines(add){
        for(const [n,pins] of all){
            for(const edge of ['next','otherwise'])if(n[edge])
                add(n.id,n[edge],edge==='otherwise'?66:split(n)?35:43,43,edge==='otherwise'?'negative':'')
            for(const [i,pin] of pins.entries()){
                if(!pin.row?.wire)continue
                const src=ids.get(pin.row.wire)
                add(src.id,n.id,outputY(src),dataY(n,i),'wire '+calculations[src.key].out)
            }
        }
    }
    return {populate,lines}
}

export function selection(v,cards){
    const src=v.port?.edge==='data'&&v.shown.find(n=>n.id===v.port.id)
    const blocked=src&&upstream(v.shown,src.id)
    for(const [id,{node}] of cards){
        for(const pin of node.querySelectorAll('.data-in')){
            const ok=src&&!blocked.has(id)&&compatible(pin.dataset.type,calculations[src.key].out)
            pin.classList.toggle('available',!!ok)
            pin.disabled=!v.tab.editable||!!v.port&&!ok
        }
        const control=node.querySelector('.logic-port.in')
        if(control)control.disabled=!v.tab.editable||!!src
        const label=node.querySelector('.logic-value-result')
        if(!label)continue
        const sample=(v.review||v.trace)?.values.get(id)
        label.textContent=types[label.dataset.type]+(sample?'  ·  '+sample.value:'')
        label.title=label.textContent
    }
}
