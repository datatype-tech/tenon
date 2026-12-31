import {tr,el,btn,span,guard} from './core.js'
import {groups,decorators,operations,status} from './behavior-data.js'
import {move,parent} from './behavior-edit.js'
import {behaviorDebug} from './logic-debug.js'
import {tests} from './logic-data.js'

function detail(n){
    if(n.reactive)return tr('每帧重查','Check every frame')
    if(n.ticks)return n.ticks+tr(' 帧',' frames')
    if(n.count)return n.count+tr(' 次',' times')
    if(n.children)return n.children.length+tr(' 项',' items')
    if(n.op==='task')return tr('等待脚本','Waiting for script')
    const op=n.op==='test'?tests[n.test]:n.op==='add'?'+=':n.op==='seek'?'→':'='
    return [n.key,op,n.source??n.value,n.op==='seek'?' · '+n.speed+tr('/秒','/s'):''].join(' ')
}

/** Draw ordered branches. Use real buttons so every operation is keyboard accessible. */
export function treeView(stage,v){
    const rows=new Map(),collapsed=v.tab.collapsedAI??=new Set()
    let dragged=null
    function branch(id,index,ids){
        const n=ids.get(id),folded=collapsed.has(id)
        const li=el('li'),row=el('div','ai-row row')
        const group=Object.hasOwn(groups,n.op)
        row.dataset.family=group?'group':Object.hasOwn(decorators,n.op)?'decorator':n.op==='test'?'test':'action'
        if(n.children){
            const fold=btn(folded?'ChevronRight':'ChevronDown',(folded?tr('展开','Expand'):tr('收起','Collapse'))+' '+id,()=>{
                folded?collapsed.delete(id):collapsed.add(id)
                draw()
            },'','tiny',14)
            fold.setAttribute('aria-expanded',!folded)
            row.append(fold)
        }else row.append(span('','ai-twig'))
        const select=btn(null,tr('选择节点 ','Select node ')+id,()=>v.select(id),'','ai-item row')
        select.dataset.node=id
        const result=span('','ai-result')
        select.append(span(index,'ai-order'),span(operations[n.op],'ai-kind'),span(id,'mono truncate'),
            span(detail(n),'ai-detail truncate'),result)
        rows.set(id,{select,result})
        row.append(select)
        li.append(row)
        if(v.tab.editable){
            select.draggable=true
            select.ondragstart=e=>{
                dragged=id
                e.dataTransfer.effectAllowed='move'
                e.dataTransfer.setData('application/x-tenon-node',id)
            }
            select.ondragend=()=>{dragged=null;stage.querySelectorAll('.over').forEach(n=>n.classList.remove('over'))}
            if(group){
                select.ondragover=e=>{
                    if(!dragged||dragged===id)return
                    e.preventDefault()
                    select.classList.add('over')
                }
                select.ondragleave=()=>select.classList.remove('over')
                select.ondrop=e=>{
                    if(!dragged)return
                    e.preventDefault();e.stopPropagation()
                    const source=dragged
                    dragged=null;collapsed.delete(id);select.classList.remove('over')
                    guard(()=>v.commit(d=>move(d,source,id)))()
                }
            }
        }
        if(n.children&&!folded){
            const list=el('ol')
            n.children.forEach((child,i)=>list.append(branch(child,i+1,ids)))
            li.append(list)
        }
        return li
    }
    function draw(){
        rows.clear()
        const tree=el('ol','ai-tree')
        tree.append(branch(v.data.root,tr('根','Root'),new Map(v.data.nodes.map(n=>[n.id,n]))))
        stage.replaceChildren(tree)
        highlight()
    }
    function highlight(){
        for(const [id,{select,result}] of rows){
            const live=v.live?.values.node===id
            const state=v.live?(live?v.live.values.status:null):v.trace?.states.get(id)
            select.setAttribute('aria-pressed',id===v.selected)
            select.dataset.probe=behaviorDebug.nodeMode(id)
            select.classList.toggle('live',live)
            result.dataset.state=state??''
            result.textContent=state==null?'':status[state]
        }
    }
    function reveal(id){
        if(!rows.has(id)){
            for(let p=parent(v.data,id);p;p=parent(v.data,p.id))collapsed.delete(p.id)
            draw()
        }
        rows.get(id)?.select.scrollIntoView({block:'nearest',inline:'nearest'})
    }
    return {draw,highlight,reveal}
}
