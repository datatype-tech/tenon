import {$,t,api,message,size} from './text.js'
import {titlePicker} from './title-picker.js'
import {row} from './extension.js'

const optional=['engine','bid','games']
export const canRemove=selected=>optional.some(key=>selected?.[key])

/** Only installed components are offered. Dependent private tools are shown explicitly. */
export function remove(machine,status,onStart){
    const dialog=$('extra-panel'),confirm=$('extra-confirm'),error=$('extra-error')
    const groups=optional.filter(key=>status.selected[key])
    $('extra-title').textContent=t('removeComponents')
    $('extra-path').textContent=status.path
    $('extra-items').replaceChildren()
    $('extra-hint').textContent=t('removalHint')
    $('extra-hint').hidden=false
    $('extra-amount').textContent=t('recoverySize')
    confirm.textContent=t('moveToRecovery')
    const rows=Object.fromEntries(groups.map(key=>[key,row(key,machine,false,'remove')]))
    const {engine,bid,games}=rows
    if(engine)engine.note.textContent=t('engineDesc')
    if(games)games.note.textContent=t('gamesDesc')
    const titles=titlePicker(machine,games?.input,'remove',status.selected)
    const chosen=()=>groups.filter(key=>rows[key].input.checked&&!(titles&&key==='games'))
        .concat(titles?.groups()||[])
    let ownBid=false,busy=false
    function update(){
        if(bid){
            const linked=engine.input.checked
            bid.input.disabled=linked
            bid.input.checked=linked||ownBid
            bid.note.textContent=t(linked?'removeLinked':'privateCopy')
        }
        titles?.display()
        const items=chosen()
        confirm.disabled=busy||!items.length
        const extra=titles&&games.input.checked?titles.amount():0
        $('extra-size').textContent=size(items.reduce((sum,key)=>sum+(titles&&key==='games'?0:machine.sizes[key]||0),extra))
        error.hidden=true
    }
    for(const [key,{input}] of Object.entries(rows)){
        input.onchange=()=>{
            if(key==='bid')ownBid=input.checked
            update()
        }
    }
    const cancel=$('extra-cancel')
    cancel.onclick=()=>dialog.close()
    const dismiss=e=>{if(busy)e.preventDefault()}
    dialog.addEventListener('cancel',dismiss)
    dialog.addEventListener('close',()=>dialog.removeEventListener('cancel',dismiss),{once:true})
    confirm.onclick=async()=>{
        if(confirm.disabled||busy)return
        const remove=chosen()
        busy=true
        confirm.disabled=cancel.disabled=true
        $('extra-items').inert=true
        try{
            const state=await api('remove',{path:status.path,remove})
            dialog.close()
            onStart(state)
        }catch(e){
            error.textContent=message(e.message)
            error.hidden=false
            confirm.disabled=false
        }finally{
            busy=false
            cancel.disabled=false
            $('extra-items').inert=false
        }
    }
    update()
    dialog.showModal()
}
