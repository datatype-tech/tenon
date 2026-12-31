import {$,lang,t,message,size,api,storageError} from './text.js'
import {icon} from './icons.js'
import {titlePicker,setCatalog} from './title-picker.js'
import {requirements} from './requirements.js'

export function choices(machine,settings,games){
    setCatalog(games)
    const controls=new Map()
    const runtime=requirements(machine,previous=>{
        if(!machine.available||!previous)settings.engine=machine.available
        if(!settings.engine||machine.bidDisabled)settings.bid='auto'
        redraw()
    })
    const win=machine.platform==='windows'
    let revision=0,timer,ready=false,installed,upgrade
    $('system').textContent=(win?'Windows':'Linux')+' x64'
    $('version').textContent=machine.version
    $('path').value=settings.path
    $('shortcut').checked=settings.shortcut
    $('shortcut').onchange=()=>{settings.shortcut=$('shortcut').checked}
    function error(code,info){
        $('error').hidden=!code
        $('error').textContent=code?(info?storageError(info,machine):message(code)):''
    }
    function update(delay=0){
        const id=++revision
        ready=false
        $('install').disabled=true
        clearTimeout(timer)
        timer=setTimeout(async()=>{
            try{
                const info=await api('quote',settings)
                if(id!==revision)return
                upgrade=info.upgrade
                installed=info.verify||upgrade?info.selected:null
                display()
                const required=$('required')
                required.textContent=size(info.required??info.size)
                required.title=info.required?t('reserve',size(machine.reserve)):''
                required.setAttribute('aria-description',required.title)
                $('free').textContent=info.free>0||info.error==='space'?size(info.free):'—'
                error(info.error,info)
                ready=!info.error
                $('install').disabled=!ready
            }catch{if(id===revision)error('disconnected')}
        },delay)
    }
    function component(key){
        const el=name=>document.createElement(name)
        const row=el('label'),input=el('input'),description=el('div')
        const title=el('strong'),hint=el('small'),badge=el('em'),amount=el('span')
        row.className='item'
        description.className='desc'
        input.type='checkbox'
        input.id=key
        amount.textContent=size(machine.sizes[key])
        amount.className='size'
        description.append(title,badge,hint)
        row.append(input,icon(key),description,amount)
        $('items').append(row)
        input.onchange=()=>{
            if(key==='bid')settings.bid=input.checked?'install':'skip'
            else settings[key]=input.checked
            if(key==='games'&&titles)settings.titles=input.checked?titles.titles():''
            if(!settings.engine)settings.bid='auto'
            redraw()
        }
        controls.set(key,(checked,locked,note,tag)=>{
            input.checked=checked
            input.disabled=locked
            title.textContent=t(key)+(key==='bid'?' '+machine.compiler:'')
            badge.hidden=!tag
            badge.className=tag==='present'?'found':''
            badge.textContent=tag?t(tag):''
            const value=note==='needsGlibc'?machine.minimum?.[key]:note==='missing'?machine.compiler:machine.existing
            hint.textContent=t(note,value)
            hint.title=key==='bid'?machine.location:''
            input.setAttribute('aria-label',title.textContent)
        })
    }
    $('auto').onclick=()=>{
        settings.bid='auto'
        redraw()
        $('bid').focus()
    }
    function display(){
        const check=!!installed
        $('plan').querySelector('h1').textContent=t(upgrade?'upgradeHeading':check?'verifyHeading':'heading')
        $('install').querySelector('span').textContent=t(upgrade?'upgradeReview':check?'check':'install')
        $('plan').querySelector('[data-i18n="needed"]').textContent=t(check&&!upgrade?'savedSize':'needed')
        $('shortcut').disabled=check
        $('extras').hidden=check
        runtime()
        $('readOnly').hidden=!check
        $('readOnly').textContent=t(upgrade?'upgradeNotice':'readOnly')
        if(check){
            $('auto').hidden=true
            for(const [key,set] of controls)set(!!installed[key],true,installed[key]?'included':'excluded','')
            titles?.display(installed)
            return
        }
        const automatic=settings.bid==='auto'
        const bundle=settings.bid==='install'||automatic&&!machine.compatible
        const tag=automatic?(machine.compatible?'present':'automatic'):'manual'
        $('auto').hidden=automatic||!settings.engine||machine.bidDisabled
        const status=machine.existing===machine.compiler?'incomplete':machine.existing?'mismatch':'missing'
        const note=automatic?(machine.compatible?'found':status):bundle?'chosen':'off'
        controls.get('editor')(true,true,'editorDesc','required')
        const engine=machine.available?(win?'wsl':'engineDesc'):machine.minimum?.engine?'needsGlibc':'noWSL'
        controls.get('engine')(settings.engine,!machine.available,engine)
        const enabled=settings.engine&&!machine.bidDisabled
        const bid=enabled?note:settings.engine?'needsGlibc':'noEngine'
        controls.get('bid')(enabled&&bundle,!enabled,bid,enabled?tag:'')
        controls.get('games')(settings.games,false,'gamesDesc')
        titles?.display()
        $('shortcut').nextElementSibling.textContent=t(win?'shortcutWin':'shortcut')
    }
    function redraw(){
        settings.language=lang()
        display()
        update()
    }
    for(const name of ['editor','engine','bid','games'])component(name)
    const titles=titlePicker(machine,$('games'),'install',{},settings.titles)
    $('path').oninput=()=>{
        settings.path=$('path').value
        if(installed){installed=null;upgrade=null;display()}
        update(160)
    }
    return {redraw,error,ready:()=>ready,task:()=>upgrade?'upgrade-check':installed?'verify':'install'}
}
