import {$,t,api,message,size} from './text.js'
import {canExtend,extend} from './extension.js'
import {canRemove,remove} from './removal.js'

/** A separate confirmation step prevents confusion with optional component removal. */
function confirmRemoval(state,start){
    const dialog=$('uninstall-panel'),ack=$('uninstall-ack'),confirm=$('uninstall-confirm')
    const cancel=$('uninstall-cancel'),error=$('uninstall-error')
    $('uninstall-path').textContent=state.path
    $('uninstall-info').textContent=t('fileCount',state.checked)+'   ·   '+size(state.total)
    error.hidden=true
    confirm.disabled=true
    ack.checked=false
    ack.onchange=()=>{confirm.disabled=!ack.checked}
    dialog.oncancel=e=>{if(ack.disabled)e.preventDefault()}
    cancel.onclick=()=>dialog.close()
    confirm.onclick=async()=>{
        if(!ack.checked||ack.disabled)return
        cancel.disabled=ack.disabled=confirm.disabled=true
        try{
            const result=await api('uninstall',{path:state.path,confirm:true})
            dialog.close()
            start(result)
        }catch(e){
            error.textContent=message(e.message)
            error.hidden=false
        }finally{
            ack.disabled=cancel.disabled=false
            ack.checked=false
        }
    }
    dialog.showModal()
    cancel.focus()
}

/** Maintenance actions only apply to the exact path and component set last checked. */
export function maintenance(machine,next,action,start,retry,quit){
    const detail=$('detail')
    if(next.phase==='uninstalled'){
        detail.textContent=t('uninstallCount',next.removed)+'  ·  '+size(next.reclaimed||0)+'\n'+next.path+
            '\n\n'+t('uninstallSaved')
        if(next.backup)detail.textContent+='\n'+t('uninstallBackup')+'\n'+next.backup
        if(next.shortcutFailed)detail.textContent+='\n'+t('uninstallLink')
        action('retry',retry)
        action('quit',quit,true)
        return
    }
    detail.textContent=(next.repaired?t('repairCount',next.repaired)+' · ':'')+t('fileCount',next.checked)+'\n'+next.path
    if(next.removed)detail.textContent=t('removeCount',next.removed)+' · '+size(next.recoveryBytes)+'\n'+detail.textContent
    if(next.backup)detail.textContent+='\n\n'+t('recovery')+'\n'+next.backup
    action('retry',retry)
    const more=canExtend(machine,next.selected)
    if(more)action('addComponents',()=>extend(machine,next,start),true)
    if(canRemove(next.selected))action('removeComponents',()=>remove(machine,next,start))
    const button=action('uninstall',()=>confirmRemoval(next,start))
    button.id='uninstall'
    action('quit',quit,!more)
}
