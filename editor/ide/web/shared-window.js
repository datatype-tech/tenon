import {tr,$,act,state as S,el,input,btn,span,icon,setting,guard,base,dirty,textOf,toast,on} from './core.js'
import {confirm,panel} from './dialogs.js'
import {owned,settle,tick} from './shared-session.js'
import {peerColor} from './shared-presence.js'
import {conflictRows} from './shared-choices.js'

let showing
on('shared',t=>{if(showing?.t===t)showing.refresh()})

async function enter(t,join){
    const body=el('div','stack'),name=input(tr('显示名称','Display name'),setting('sharedName')||'')
    name.id='shared-name'
    name.maxLength=24
    body.append(span(t.path,'truncate'),name,
        el('p','dialog-text',tr('打开同一个本机编辑器地址，加入此文件就能共同编辑。保存前，修改仅同步到共享草稿。','Open this editor URL on the same computer and join this file. Changes sync to a shared draft until you save.')),
        el('p','dialog-text',dirty(t)?tr('本地未保存的修改会参与合并。','Your unsaved changes will be merged.'):tr('协作期间会暂停此文件的自动保存。','This file will stop autosaving during live editing.')))
    const answer=panel(tr('实时协作','Live editing'),body,[['',tr('取消','Cancel')],['join',tr('加入协作','Join'),'primary','Radio']])
    name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('modal').close('join')}
    name.focus()
    name.select()
    if(await answer!=='join')return false
    await join(t,name.value.trim())
    setting('sharedName',name.value.trim())
    return true
}

function control(id,image,title,action,style='solid'){
    const node=btn(image,title,action,title,style,15)
    node.id='shared-'+id
    return node
}

function member(t,s,u){
    const mine=s.mine===u.id
    const row=el('div','row sh-user')
    const go=async()=>{
        $('modal').close('')
        if(u.entity&&t.kind==='scene'){
            await act.open(t.path,'visual')
            if(S.scene?.entries.has(u.entity))return act.select(u.entity,true)
        }
        await act.goto(t.path,u.line,u.column)
    }
    const avatar=span([...u.name][0],'sh-avatar '+peerColor(u.id))
    const name=span(u.name,'truncate')
    name.title=u.name
    row.append(avatar,name)
    if(mine)row.append(span(tr('我','Me'),'sh-me'))
    if(s.owner===u.id)row.append(icon('Lock',13))
    row.append(span('','fill'))
    const target=u.entity||(tr('行 ','Line ')+u.line+tr(' · 列 ',' · Column ')+u.column)
    const address=btn(u.entity?'Box':'MousePointer2',tr('前往 ','Go to ')+u.name+tr(' 的位置','\'s position'),go,target,'sh-go',13)
    address.disabled=mine
    row.append(address)
    return row
}

function eventRow(t,s,e,actions){
    const row=el('div','row sh-event')
    const time=new Date(e.time).toLocaleTimeString('zh-CN',{hour12:false})
    row.append(span('v'+e.version,'sh-version'),span(e.name,'truncate'),
        span(e.undo?tr('撤回 v','Undo v')+e.undo:tr('编辑','Edit'),'sh-verb'),span('','fill'),span(time,'sh-time'))
    if(e.author===s.mine&&e.available){
        const undo=btn('Undo2',tr('撤回 v','Undo v')+e.version,()=>actions.sharedUndo(t,false,e.version),'','square',15)
        undo.disabled=!!s.clash||owned(s)
        row.append(undo)
    }else row.append(span('','sh-blank'))
    return row
}

function status(t,s){
    if(s.error)return s.error
    if(s.clash)return tr('有 ','Found ')+s.clash.items.length+tr(' 处修改重叠',' overlapping changes')
    if(t.fields?.size)return tr('待应用检查器属性','Pending inspector values')
    if(owned(s))return s.users.find(u=>u.id===s.owner)?.name+tr(' 正在独占编辑',' has exclusive access')
    if(s.anchor!==textOf(t)||s.latest!==s.base)return tr('同步中','Syncing')
    return dirty(t)?tr('已同步 · 未写入磁盘','Synced · Unsaved'):tr('已保存到磁盘','Saved to disk')
}

/** Redraw on membership or revision changes, keeping scroll and keyboard focus intact. */
export async function openWindow(t,actions){
    if(!t.coedit&&!await enter(t,actions.join))return
    const s=t.coedit
    if(!s)return
    const body=el('div','sh-content scroller'),info=el('div','row sh-info')
    const users=el('section','sh-users'),events=el('section','sh-events'),conflicts=el('div','sh-conflicts')
    const bar=el('div','row sh-actions')
    const leave=control('leave','LogOut',tr('退出','Leave'),async()=>{
        $('modal').close('')
        if(dirty(t)&&!await confirm(tr('退出实时协作','Leave live editing'),tr('未保存的内容将留在本地。最后一个人退出后，共享历史会清除。',
            'Unsaved changes stay in your local draft. Shared history is cleared after everyone leaves.'),tr('保留草稿并退出','Keep draft and leave')))
            return openWindow(t,actions)
        if(t.coedit===s)actions.depart(t)
    })
    const save=control('save','Save',tr('保存文件','Save file'),async()=>{
        if(await act.save(false,t))await tick(t)
    },'primary')
    body.append(info,conflicts,users,events)
    let signature=''
    function refresh(){
        if(!body.isConnected)return
        if(t.coedit!==s)return $('modal').close('')
        const note=status(t,s)
        const key=JSON.stringify([s.users,s.owner,s.latest,note,s.clash?.text,s.clash?.against])
        if(signature===key)return
        signature=key
        const y=body.scrollTop,focus=document.activeElement.id
        const path=span(t.path,'truncate fill')
        path.title=t.path
        info.replaceChildren(icon('Radio',17),path,span('v'+s.latest,'sh-version'),span(note,'sh-state'))
        conflictRows(conflicts,t,s)
        users.replaceChildren(el('h3','',tr('参与者 · ','Participants · ')+s.users.length),...s.users.map(u=>member(t,s,u)))
        const history=[...s.events].reverse().map(e=>eventRow(t,s,e,actions))
        const head=el('h3','',tr('共享历史','Shared history'))
        head.append(span(tr('最近 32 次 · 可撤回自己的修改','Last 32 edits · Undo your own changes')))
        events.replaceChildren(head,...history)
        if(!history.length)events.append(el('p','sh-empty',tr('编辑这个文件后，可以在这里查看每次同步。','Edits will appear here as they sync.')))
        const lock=s.owner===s.mine
        const toggle=control('lock',lock?'LockOpen':'Lock',lock?tr('释放独占','Release lock'):tr('独占编辑','Edit exclusively'),async()=>{
            if(!lock)await settle(t)
            await tick(t,lock?'unlock':'lock')
        })
        toggle.disabled=owned(s)
        save.disabled=!!(s.error||s.clash||owned(s))||!dirty(t)
        bar.replaceChildren(leave,span('','fill'),toggle,save)
        body.scrollTop=y
        if(focus.startsWith('shared-'))$(focus)?.focus({preventScroll:true})
    }
    const dialog=panel(tr('实时协作 · ','Live editing · ')+base(t.path),body,[],'shared-window')
    $('modal').append(bar)
    showing={t,refresh}
    refresh()
    try{await dialog}finally{if(showing?.refresh===refresh)showing=null}
}
