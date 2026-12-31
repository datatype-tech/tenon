import {tr,$,act,state as S,el,btn,span,input,on,emit,demo,toast,base} from './core.js'
import {components,moved,rounded} from './live-transform.js'
import {keep,target} from './live-keep.js'

let pending,token=0,stamps,expired=false
const history=new Map()
const page=256
const refresh=()=>{if($('live-world'))render($('live-world'))}
function reset(){
    clearTimeout(pending?.timer)
    pending=null
    S.liveId=null
    S.liveWorld=null
    expired=false
    history.clear()
}
on('stopped',reset)
on('connected',()=>{
    reset()
    stamps=new Map([...S.files.values()].filter(f=>f.kind==='scene').map(f=>[f.path,f.stamp]))
})

function request(search='',start=0,change,undo){
    if(!S.playing||pending)return
    if(S.hold)return toast(tr('请先退出源码断点','Leave the source breakpoint first'))
    const world=S.liveWorld
    const q={action:'world',token:++token,search,start}
    if(change)Object.assign(q,{serial:world.serial,path:world.path,tick:world.tick,change})
    const timer=setTimeout(()=>{
        pending=null
        expired=true
        toast(tr('等待重绘超时，请在首帧完成后重新读取','Redraw timed out. Retry after the first frame.'),'error')
        refresh()
    },20000)
    pending={token,timer,change,undo}
    act.postSource(q)
    refresh()
}
on('world',value=>{
    if(!pending||value?.token!==pending.token)return
    clearTimeout(pending.timer)
    const {change,undo}=pending
    pending=null
    if(value.error)toast(value.error,'error')
    if(Array.isArray(value.rows)){
        if(value.path!==S.liveWorld?.path||value.tick!==S.liveWorld?.tick)history.clear()
        if(change&&!value.error){
            const {id,prior,wasEnabled}=change
            const stack=history.get(id)||[]
            if(undo)stack.pop()
            else stack.push({pose:prior,enabled:wasEnabled})
            if(stack.length>32)stack.shift()
            history.set(id,stack)
        }
        S.liveWorld=value
        expired=false
    }else if(change)expired=true
    refresh()
    emit('live-tree',true)
})
on('live-read',()=>request())
on('live-pick',id=>{
    if(pending)return
    S.liveId=id
    refresh()
    emit('live-tree',true)
})
on('stats',s=>{
    if(S.liveWorld&&!pending&&!expired&&+s.ticks>S.liveWorld.tick){
        expired=true
        refresh()
    }
})

function action(id,glyph,title,fn,cls='solid'){
    const b=btn(glyph,title,fn,title,cls,14)
    b.id='world-'+id
    b.disabled=!!pending
    return b
}
const vector=v=>v.map(n=>Number(n.toPrecision(6))).join('  ')
function inspect(box,world,node){
    if(!node)return box.append(span(tr('没有匹配的实体','No matching entities'),'muted'))
    S.liveId=node.id
    const label=el('div','row')
    label.append(span(node.name,'bright truncate fill'),span(node.visible?tr('可见','Visible'):tr('隐藏','Hide'),'small muted'))
    box.append(label,span((node.owner?tr('父级 ','Parent ')+node.owner+' · ':'')+node.kind+
        (node.material>=0?tr(' · 材质 #',' · Material #')+node.material:''),'small sub'),
        span(tr('世界位置  ','World position  ')+vector(node.position),'small muted world-point'))
    if(!node.id||expired)return
    const form=el('div','stack live-transform'),axes={}
    const pose=components(node.local)
    for(const [key,title] of [['pos',tr('位置','Position')],['rot',tr('旋转°','Rotation °')],['size',tr('缩放','Scale')]]){
        if(!pose[key])continue
        const row=el('div','live-axes')
        row.append(span(title,'muted small'))
        axes[key]=pose[key].map((n,i)=>{
            const axis='XYZ'[i],field=input(title+' '+axis,rounded(n),'number')
            field.id='world-'+key+i
            field.step='any'
            field.title=tr('局部','Local')+title+' '+axis
            field.disabled=!!pending
            row.append(field)
            return field
        })
        form.append(row)
    }
    const enable=el('label','row check')
    const check=input(tr('自身可见','Visible locally'),'','checkbox')
    check.id='world-enabled'
    check.checked=node.enabled
    check.disabled=!!pending
    enable.append(check,span(tr('自身可见','Visible locally'),'sub small'))
    if(node.enabled&&!node.visible)enable.append(span(tr('父级已隐藏','Parent hidden'),'small muted'))
    const actions=el('div','row')
    const send=(pose,enabled,undo=false)=>{
        const {id,parent,name,kind,enabled:wasEnabled,local:prior}=node
        request(world.search,world.start,{id,parent,name,kind,prior,wasEnabled,pose,enabled},undo)
    }
    const apply=action('apply','Check',tr('应用到试玩','Apply in play'),()=>{
        const fields={}
        for(const [key,row] of Object.entries(axes))fields[key]=row.map(f=>f.valueAsNumber)
        send(moved(node.local,fields),check.checked)
    },'primary fill')
    const before=history.get(node.id)?.at(-1)
    const undo=action('undo','Undo2',tr('撤销','Undo'),()=>send(before.pose,before.enabled,true))
    undo.disabled||=!before
    actions.append(apply,undo)
    form.append(enable,actions)
    if(pose.rot&&target(world,node))
        form.append(action('keep','Save',tr('保留到关卡…','Keep in level…'),()=>keep(world,node,stamps)))
    else form.append(span(tr('此实体仅支持试玩编辑','Only editable during play'),'small muted'))
    box.append(form)
}

/** All queries are explicit, so paused simulations have no additional polling or redraws. */
function render(box){
    box.replaceChildren()
    const world=S.liveWorld
    const title=pending?tr('等待重绘…','Redrawing…'):world?tr('重新读取','Refresh'):tr('暂停并检查','Pause and inspect')
    const read=action('read',world?'RotateCcw':'Pause',title,()=>request(world?.search,world?.start))
    box.append(read)
    if(!world)return
    box.append(span((base(world.path)||tr('运行时','Runtime'))+tr(' · 第 ',' · Line ')+world.tick+tr(' 刻 · ',' ticks · ')+world.count+tr(' 个实体',' entities'),'small sub'))
    if(expired)box.append(span(tr('快照已过期，请重新读取','Snapshot expired. Refresh to continue.'),'small muted'))
    const row=el('div','row')
    const field=input(tr('名称、类型或 #编号','Name, type or #ID'),world.search,'search')
    field.maxLength=128
    field.id='world-filter'
    field.className='fill'
    field.onkeydown=e=>{if(e.key==='Enter')request(field.value)}
    const search=btn('Search',tr('搜索实体','Search entities'),()=>request(field.value))
    field.disabled=search.disabled=!!pending
    row.append(field,search)
    box.append(row)
    const {start,matched,rows}=world
    if(start||matched>page){
        const pages=el('div','row')
        const back=btn('ChevronLeft',tr('上一页','Previous page'),()=>request(world.search,Math.max(0,start-page)))
        const next=btn('ChevronRight',tr('下一页','Next page'),()=>request(world.search,start+page))
        back.disabled=!!pending||!start
        next.disabled=!!pending||start+page>=matched
        pages.append(back,span((rows.length?start+1:0)+' – '+(start+rows.length)+' / '+matched,'fill small'),next)
        box.append(pages)
    }
    const select=el('select')
    select.id='world-nodes'
    select.setAttribute('aria-label',tr('试玩实体','Runtime entities'))
    for(const n of rows)select.append(new Option('#'+n.id+'  '+n.name+' · '+n.kind,n.id,false,n.id===S.liveId))
    select.onchange=()=>emit('live-pick',+select.value)
    select.disabled=!!pending
    if(rows.length)box.append(select)
    inspect(box,world,rows.find(n=>n.id===S.liveId)||rows.find(n=>n.id>0)||rows[0])
    select.value=S.liveId
}
export function liveWorld(root,group){
    if(demo||!S.playing)return
    const box=group(root,'Box',tr('试玩场景','Runtime scene'))
    box.id='live-world'
    render(box)
}
