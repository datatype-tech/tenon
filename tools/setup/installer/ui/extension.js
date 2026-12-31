import {$,t,api,message,size} from './text.js'
import {titlePicker,installedGames} from './title-picker.js'
import {icon} from './icons.js'

const groups=['editor','engine','bid','games']

/** Only an explicit selection following a successful verification can extend the installation. */
export function canExtend(machine,existing){
    const partial=machine.titles&&installedGames(existing).length<Object.keys(machine.titles).length
    return !!existing&&(!existing.games||partial||machine.available&&
        (!existing.engine||!existing.bid&&!machine.bidDisabled))
}

export function row(key,machine,locked,operation='add'){
    const el=tag=>document.createElement(tag)
    const entry=el('label'),input=el('input'),desc=el('div')
    const label=el('strong'),note=el('small'),amount=el('span')
    entry.className='item'
    input.type='checkbox'
    input.id=operation+'-'+key
    input.disabled=locked
    input.checked=locked
    desc.className='desc'
    label.textContent=t(key)+(key==='bid'?' '+machine.compiler:'')
    input.setAttribute('aria-label',label.textContent)
    desc.append(label,note)
    amount.className='size'
    amount.textContent=size(machine.sizes[key])
    entry.append(input,icon(key),desc,amount)
    $('extra-items').append(entry)
    return {input,note}
}

export function extend(machine,status,onStart){
    const dialog=$('extra-panel'),confirm=$('extra-confirm'),error=$('extra-error')
    const existing=status.selected
    const win=machine.platform==='windows'
    $('extra-title').textContent=t('addComponents')
    $('extra-hint').hidden=true
    $('extra-amount').textContent=t('needed')
    $('extra-size').title=t('reserve',size(machine.reserve))
    confirm.textContent=t('addInstall')
    $('extra-items').replaceChildren()
    $('extra-path').textContent=status.path
    error.hidden=true
    const rows=Object.fromEntries(groups.map(key=>[key,row(key,machine,!!existing[key])]))
    const {engine,bid}=rows
    let automatic=true
    const titles=titlePicker(machine,rows.games.input,'add',existing)
    const planned=()=>groups.filter(key=>!existing[key]&&rows[key].input.checked&&!(titles&&key==='games'))
        .concat(titles?.groups()||[])

    function update(){
        for(const key of groups){
            if(existing[key])rows[key].note.textContent=t('alreadyInstalled')
        }
        if(!existing.engine){
            engine.input.disabled=!machine.available
            engine.note.textContent=machine.available?t(win?'wsl':'engineDesc'):
                machine.minimum?.engine?t('needsGlibc',machine.minimum.engine):t('noWSL')
        }
        if(!existing.bid){
            const enabled=machine.available&&engine.input.checked&&!machine.bidDisabled
            bid.input.disabled=!enabled
            if(!enabled||automatic)bid.input.checked=enabled&&!machine.compatible
            const note=!enabled?'noEngine':automatic&&machine.compatible?'found':
                bid.input.checked?'chosen':'off'
            bid.note.textContent=machine.bidDisabled?t('needsGlibc',machine.minimum.bid):t(note,machine.existing)
        }
        if(!existing.games)rows.games.note.textContent=t('gamesDesc')
        titles?.display()
        const active=planned()
        confirm.disabled=active.length===0
        const games=titles&&rows.games.input.checked?titles.amount():0
        const bytes=active.reduce((sum,key)=>sum+(titles&&key==='games'?0:machine.sizes[key]||0),games)
        $('extra-size').textContent=size(bytes+(active.length?machine.reserve:0))
        error.hidden=true
    }
    for(const [key,{input}] of Object.entries(rows)){
        input.onchange=()=>{
            if(key==='bid')automatic=false
            if(key==='engine'&&!input.checked)automatic=true
            update()
        }
    }
    $('extra-cancel').onclick=()=>dialog.close()
    confirm.onclick=async()=>{
        if(confirm.disabled)return
        confirm.disabled=true
        try{
            const state=await api('add',{path:status.path,add:planned()})
            dialog.close()
            onStart(state)
        }catch(e){
            error.textContent=message(e.message)
            error.hidden=false
            confirm.disabled=false
        }
    }
    update()
    dialog.showModal()
}
