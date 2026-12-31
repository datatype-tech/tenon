import {tr,el,span,btn} from './core.js'
import {rules} from './land-filter.js'

/** Place inputs on the left. Disconnected nodes remain reachable even during invalid edits. */
function positions(nodes,portrait){
    const rank=new Map(),cols=[]
    for(let pass=0;pass<nodes.length;pass++)for(const n of nodes){
        if(rank.has(n.id))continue
        const deps=[n.a,n.b].filter(Boolean)
        if(deps.every(k=>rank.has(k)))rank.set(n.id,Math.max(-1,...deps.map(k=>rank.get(k)))+1)
    }
    /** Pull short branches towards their consumers so wires avoid intermediate nodes. */
    for(const id of [...rank.keys()].reverse()){
        const next=nodes.filter(n=>n.a===id||n.b===id).map(n=>rank.get(n.id)).filter(Number.isFinite)
        if(next.length)rank.set(id,Math.min(...next)-1)
    }
    for(const n of nodes)(cols[rank.get(n.id)??0]??=[]).push(n)
    const lanes=Math.max(...cols.map(c=>c.length))
    const h=lanes*92,points=new Map()
    if(portrait){
        const w=lanes*158
        cols.forEach((c,i)=>c.forEach(({id},j)=>points.set(id,[(j+.5)*w/c.length-69,i*100+17])))
        return {points,h:cols.length*100-4,w}
    }
    cols.forEach((c,i)=>c.forEach(({id},j)=>points.set(id,[16+i*186,(j+.5)*h/c.length-31+14])))
    return {points,h:h+28,w:cols.length*186-16}
}

function description(n){
    if(n.a)return n.a+(n.b?'  ·  '+n.b:'')
    if(n.op==='noise')return n.scale+' m  /  '+n.seed
    if(n.op==='material')return n.name||tr('选择材质层','Choose layer')
    if(n.op==='constant')return String(n.value)
    if(n.low!==undefined)return n.low+' – '+n.high+(n.op==='height'?' m':'°')
    return n.id
}

function wire(svg,start,end,active,portrait){
    const path=document.createElementNS(svg.namespaceURI,'path')
    const [x,y]=start,[u,v]=end
    const delta=Math.max(24,(portrait?v-y:u-x)*.46),dx=portrait?0:delta,dy=portrait?delta:0
    path.setAttribute('d','M'+x+' '+y+' C'+(x+dx)+' '+(y+dy)+' '+(u-dx)+' '+(v-dy)+' '+u+' '+v)
    if(active)path.classList.add('linked')
    svg.append(path)
}

/** Render a selectable acyclic graph. The inspector owns all links and numeric values. */
export function drawRules(view,graph,selected,select){
    const {nodes,output}=graph
    if(!nodes.length){
        const empty=el('div','rule-empty')
        empty.append(span(tr('当前散布使用原始密度','Using the original scatter density')),span(tr('选择预设或添加一个节点','Choose a preset or add a node'),'muted'))
        view.replaceChildren(empty)
        return
    }
    const portrait=matchMedia('(max-width:540px)').matches
    const {points,h,w}=positions(nodes,portrait)
    const board=el('div','rule-board')
    board.classList.toggle('portrait',portrait)
    board.style.width=w+'px'
    board.style.height=h+'px'
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('aria-hidden','true')
    board.append(svg)
    for(const n of nodes){
        const [x,y]=points.get(n.id)
        const active=n.id===selected
        const b=btn('',rules[n.op][0]+' · '+n.id,()=>select(n.id),'','rule-node')
        b.setAttribute('aria-pressed',String(active))
        b.dataset.rule=n.id
        b.style.left=x+'px'
        b.style.top=y+'px'
        b.style.setProperty('--tint',n.a?'#eba166':n.op==='noise'?'#bdabff':'#7ad9b8')
        const name=el('div','row')
        name.title=rules[n.op][0]+' · '+n.id
        name.append(span(n.op==='noise'?tr('柔和噪声','Noise'):rules[n.op][0],'truncate fill'),span(n.id===output?tr('输出','Output'):n.id,'truncate'))
        b.append(name,span(description(n),'truncate'))
        for(const key of ['a','b'])if(rules[n.op].includes(key)){
            const offset=portrait?(n.b?(key==='a'?46:92):69):(n.b?(key==='a'?21:42):31)
            const port=el('i','rule-port')
            port.style[portrait?'left':'top']=offset+'px'
            b.append(port)
            if(!points.has(n[key]))continue
            const [left,top]=points.get(n[key])
            const source=portrait?[left+69,top+62]:[left+138,top+31]
            const target=portrait?[x+offset,y]:[x,y+offset]
            wire(svg,source,target,active||n[key]===selected,portrait)
        }
        const out=el('i','rule-port out')
        if(n.id===output)out.classList.add('final')
        b.append(out)
        board.append(b)
    }
    view.replaceChildren(board)
}
