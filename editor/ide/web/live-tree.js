import {tr,$,act,base,btn,demo,el,emit,icon,on,phone,span,state as S} from './core.js'

export const inspecting=()=>!demo&&S.playing&&S.tab?.kind==='player'
const collapsed=new Set()
on('stopped',()=>collapsed.clear())
on('connected',()=>{if(inspecting()&&S.layout.side==='hierarchy')act.drawSide()})
on('live-tree',scroll=>{
    if(!inspecting()||S.layout.side!=='hierarchy')return
    act.refreshTree()
    if(scroll)$('side-tree')?.querySelector('.current')?.scrollIntoView({block:'nearest'})
})
export function liveTitle(body,add){
    const title=btn('Pause',tr('冻结并读取当前场景','Freeze and inspect current scene'),()=>emit('live-read'),tr('暂停并检查','Pause and inspect'),'level-title',16)
    const world=S.liveWorld
    if(world)title.lastChild.textContent=(base(world.path)||tr('场景','Scene'))+tr(' · 第 ',' · Line ')+world.tick+tr(' 刻',' ticks')
    title.id='live-title'
    body.append(title)
    add('ChevronsDownUp',tr('收起子级','Collapse children'),()=>{
        S.liveWorld?.rows.forEach(n=>{if(n.id)collapsed.add(n.id)})
        act.refreshTree()
    })
}

/** The host returns a bounded page. Nodes with parents on another page are local roots. */
export function liveTree(list,filter,row,entities){
    const world=S.liveWorld
    if(!world){
        list.append(span(tr('暂停后可在这里选择试玩实体。','Pause to select runtime entities here.'),'muted small live-hint'))
        return
    }
    const title=$('live-title')
    if(title)title.lastChild.textContent=(base(world.path)||tr('场景','Scene'))+tr(' · 第 ',' · Line ')+world.tick+tr(' 刻',' ticks')
    const {rows,matched,count}=world
    if(rows.length<count)list.append(span(tr('本页 ','Page · ')+rows.length+tr(' · 匹配 ',' · Matches ')+matched+tr(' · 共 ',' · Total ')+count,'muted small live-hint'))
    const query=filter.toLowerCase(),ids=new Set(rows.map(n=>n.id))
    const children=new Map()
    for(const node of rows){
        const parent=ids.has(node.parent)?node.parent:-1
        if(!children.has(parent))children.set(parent,[])
        children.get(parent).push(node)
    }
    function branch(node,depth){
        const {id,kind,name,visible,owner}=node,sub=children.get(id)
        const open=!collapsed.has(id)
        const mark=icon(id===0?'Box':entities[kind]||'Box',15)
        mark.classList.add(!visible?'muted':id===0?'kind-scene':kind==='material'?'material':
            ['point','sun','rect','spot','light'].includes(kind)?'lamp':kind==='camera'?'lens':'kind-entity')
        const r=row(name,Math.min(8,depth),!!sub&&!query,open,mark,S.liveId===id,'live-'+id)
        r.title='#'+id+' · '+kind+(owner?' · '+owner:'')
        r.classList.toggle('live-hidden',!visible)
        r.append(el('small','muted',visible?'#'+id:tr('隐藏','Hide')))
        if(sub&&!query)r.querySelector('.tree-arrow').onclick=e=>{
            e.stopPropagation()
            if(open)collapsed.add(id)
            else collapsed.delete(id)
            act.refreshTree()
        }
        r.onclick=()=>{
            emit('live-pick',id)
            if(phone())act.hideDrawers()
        }
        list.append(r)
        if(!query&&open)sub?.forEach(n=>branch(n,depth+1))
    }
    const shown=query?rows.filter(n=>(n.name+' '+n.kind+' #'+n.id).toLowerCase().includes(query)):children.get(-1)
    shown?.forEach(n=>branch(n,0))
    if(!shown?.length)list.append(span(tr('本页无匹配项','No matches on this page'),'live-hint muted small'))
}
