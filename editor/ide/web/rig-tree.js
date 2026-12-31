import {tr,state as S,act,icon,span,base,btn} from './core.js'

export const rigTab=()=>S.tab?.kind==='rig'&&S.tab.mode!=='source'?S.tab:null
export function rigHeader(body,add){
    const tab=rigTab()
    const title=btn('Route',tr('选择当前控制文件','Select current rig'),()=>act.inspect('auto',true),base(tab.path),'level-title',16)
    body.append(title)
    add('Plus',tr('添加骨骼控制','Add rig control'),()=>tab.rig?.add())
    add('ChevronsDownUp',tr('折叠全部','Collapse all'),()=>{
        if(tab.rig){
            tab.rig.hidden=new Set((tab.rig.pose?.nodes||[]).map((_,i)=>i))
            act.refreshTree()
        }
    })
}
export function rigTree(list,filter,treeRow){
    const v=rigTab()?.rig,nodes=v?.pose?.nodes
    if(!nodes?.length){list.append(span(tr('正在读取骨架','Reading skeleton'),'muted small'));return}
    const children=new Map()
    for(const [i,n] of nodes.entries()){
        if(!children.has(n.parent))children.set(n.parent,[])
        children.get(n.parent).push(i)
    }
    function append(i,depth){
        const n=nodes[i],branch=children.has(i),open=!v.hidden.has(i)
        const row=treeRow(n.name||tr('关节 ','Joint ')+i,depth,branch,open,icon(branch?'GitFork':'CircleDot',14),v.bone===i,i)
        row.dataset.joint=i
        row.onclick=e=>{
            if(branch&&e.target.closest('.tree-arrow')){
                if(open)v.hidden.add(i);else v.hidden.delete(i)
                act.refreshTree()
            }else v.pick(i)
        }
        if(n.mapped>=0)row.append(icon('Link',12))
        list.append(row)
    }
    if(filter){
        for(const [i,n] of nodes.entries())if(n.name.toLowerCase().includes(filter.toLowerCase()))append(i,0)
        return
    }
    const stack=(children.get(-1)||[]).map(i=>[i,0]).reverse()
    while(stack.length){
        const [i,d]=stack.pop()
        append(i,Math.min(d,12))
        if(!v.hidden.has(i))for(const child of [...children.get(i)||[]].reverse())stack.push([child,d+1])
    }
}
