import {tr,act,el,btn,span,textOf} from './core.js'
import {confirm} from './dialogs.js'
import {operations,owner,types,candidates} from './logic-data.js'
import {functions,members,references} from './logic-edit.js'

/** Keep simulation state across navigation. Each board contains exactly one control-flow scope. */
export function scopes(v,kind,board){
    const nav=el('div','logic-scope row')
    const main=btn('GitFork',tr('返回主图','Back to main graph'),()=>jump(''),tr('主图','Main graph'),'tiny',13)
    const list=el('select')
    list.setAttribute('aria-label',tr('切换逻辑图','Switch graph'))
    const detail=span('','small muted truncate')
    list.onchange=()=>jump(list.value)
    nav.append(main,el('i','sep'),list,detail)
    function jump(scope){
        const target=scope||members(v.data.nodes,'')[0]?.id
        if(target)v.select(target,true)
    }
    function show(id,refresh=false){
        const nodes=v.data.nodes
        const target=nodes.find(n=>n.id===id)
        const scope=target?owner(target):v.scope||''
        const changed=scope!==v.scope
        if(!changed&&!refresh)return false
        v.tab.logicScope=v.scope=scope
        v.shown=members(nodes,scope)
        const all=functions(nodes),fn=all.find(n=>n.id===scope)
        nav.hidden=!all.length
        main.disabled=!scope
        list.replaceChildren(new Option(tr('事件与动作','Events and actions'),''),...all.map(n=>new Option(n.id,n.id)))
        list.value=scope
        detail.textContent=fn?[fn.key+' · '+types[fn.input||'number'],...(fn.params??[]).map(p=>p.key+' · '+types[p.input||'number'])].join(', ')+' → '+types[fn.output||'number']+
            ' · '+references(nodes,scope).length+tr(' 处调用',' calls'):all.length+tr(' 个函数',' functions')
        detail.title=detail.textContent
        const selected=kind.value
        kind.replaceChildren()
        for(const [op,label] of Object.entries(operations)){
            if(op==='function'||(!scope&&op==='return')||scope&&['event','wait'].includes(op))continue
            if(op==='call'&&!candidates(nodes,scope).length)continue
            kind.append(new Option(label,op))
        }
        if([...kind.options].some(o=>o.value===selected))kind.value=selected
        board.draw()
        if(changed)board.focus()
        return changed
    }
    return {nav,show}
}

export async function removeFunction(v,id,remove){
    const rows=v.data.nodes
    if(references(rows,id).length)throw Error(tr('请先删除调用该函数的节点，或把它们指向其他函数','Delete calls to this function or choose a different target first'))
    const nodes=members(rows,id)
    if(!await confirm(tr('删除函数 ','Delete function ')+id,tr('将同时删除函数内的 ','Also delete ')+nodes.length+tr(' 个节点。可用 Ctrl Z 撤销。',' nodes in this function. Press Ctrl Z to undo.'),tr('删除','Delete')))return
    if(rows!==v.data?.nodes||textOf(v.tab)!==v.source)throw Error(tr('逻辑源码已更改，请重试','Logic source changed. Try again.'))
    remove()
    for(const node of nodes)act.renamePoint('logic.'+node.id,'')
}
