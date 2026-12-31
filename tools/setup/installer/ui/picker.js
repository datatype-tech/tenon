import {$,t,api,message,size,storageError} from './text.js'
import {icon} from './icons.js'

/** Preview the exact installation target without creating folders while browsing. */
export function picker(machine,options){
    const win=machine.platform==='windows', separator=win?'\\':'/'
    const dialog=$('picker'),location=$('location'),filter=$('filter')
    const child=$('child'),here=$('here'),info=$('directory-info'),choose=$('choose')
    let current,listing=0,proposal=0,searchTimer,previewTimer,candidate=''
    const parent=path=>path.endsWith(separator)?path:path+separator
    function note(text,issue=false){
        info.classList.toggle('issue',issue)
        info.textContent=text
    }
    function reset(){
        clearTimeout(previewTimer)
        candidate=''
        choose.disabled=true
        return ++proposal
    }
    function preview(delay=0){
        const id=reset()
        if(!current||!dialog.open||current.path!==location.value)return
        child.disabled=here.checked
        const name=child.value
        if(!here.checked&&(!name.trim()||name.startsWith('/')||win&&name.startsWith('\\'))){
            $('selection').textContent=''
            note(message('path'),true)
            return
        }
        const path=here.checked?current.path:parent(current.path)+name
        $('selection').textContent=path
        note(t('loading'))
        previewTimer=setTimeout(async()=>{
            try{
                const q=await api('quote',{...options,path})
                if(id!==proposal||!dialog.open)return
                if(q.error){note(storageError(q,machine),true);return}
                const action=q.upgrade?'upgradeHeading':q.verify?'verifyHeading':'newInstall'
                const details=[t(action)]
                if(q.required)details.push(t('needed')+'  '+size(q.required))
                if(q.free>0)details.push(t('available')+'  '+size(q.free))
                note(details.join('    ·    '))
                candidate=q.path
                $('selection').textContent=q.path
                choose.disabled=!candidate
            }catch(e){if(id===proposal)note(message(e.message),true)}
        },delay)
    }
    function folder(name,path,home=false){
        const button=document.createElement('button'),label=document.createElement('span')
        label.textContent=name
        button.title=path
        if(!home)button.append(icon('folder'))
        button.append(label)
        button.onclick=()=>read(path)
        return button
    }
    function fill(data){
        const dir=parent(data.path)
        const buttons=data.entries.map(name=>folder(name,dir+name))
        if(!buttons.length||data.truncated){
            const hint=document.createElement('p')
            hint.textContent=t(data.truncated?'many':filter.value.trim()?'noneFound':'empty')
            buttons.push(hint)
        }
        dialog.querySelector('nav').replaceChildren(...data.places.map((p,i)=>folder(i?p:t('home'),p,true)))
        $('directories').replaceChildren(...buttons)
        $('directories').scrollTop=0
    }
    /** A late listing must never replace a manually edited address or restore a stale selection. */
    async function read(path,reload=false){
        clearTimeout(searchTimer)
        const id=++listing
        if(!reload){
            reset()
            current=null
            filter.value=''
            location.value=path
            $('selection').textContent=''
            note(t('loading'))
            $('parent').disabled=filter.disabled=here.disabled=child.disabled=true
            $('directories').replaceChildren()
        }
        try{
            const data=await api('list',{path,hidden:$('hidden').checked,filter:filter.value})
            if(listing!==id||!dialog.open)return
            fill(data)
            if(reload)return
            current=data
            location.value=data.path
            location.scrollLeft=location.scrollWidth
            $('parent').disabled=data.path===data.parent
            filter.disabled=here.disabled=false
            here.checked=data.path===data.destination
            child.value=here.checked?'Tenon':data.destination.slice(parent(data.path).length)
            preview()
        }catch(e){
            if(listing===id){
                reset()
                note(message(e.message),true)
                $('directories').replaceChildren()
            }
        }
    }
    $('browse').onclick=()=>{
        dialog.showModal()
        filter.placeholder=t('filter')
        read($('path').value||machine.path)
    }
    $('visit').onclick=()=>read(location.value)
    location.onkeydown=e=>{
        if(e.key==='Enter'&&!e.isComposing){e.preventDefault();read(location.value)}
    }
    location.oninput=()=>{
        reset()
        ++listing
        clearTimeout(searchTimer)
        current=null
        here.disabled=child.disabled=filter.disabled=$('parent').disabled=true
        $('directories').replaceChildren()
        $('selection').textContent=''
        note(t('confirmPath'))
    }
    filter.oninput=()=>{
        ++listing
        clearTimeout(searchTimer)
        searchTimer=setTimeout(()=>read(location.value,true),140)
    }
    filter.onkeydown=e=>{
        if(e.key==='ArrowDown')$('directories').querySelector('button')?.focus()
    }
    child.oninput=()=>preview(120)
    child.onkeydown=e=>{
        if(e.key==='Enter'&&!e.isComposing&&!choose.disabled)choose.click()
    }
    here.onchange=()=>preview()
    $('hidden').onchange=()=>read(location.value,!!current)
    $('parent').onclick=()=>read(current?.parent||machine.path)
    $('dismiss').onclick=$('dismiss-bottom').onclick=()=>dialog.close()
    dialog.onclose=()=>{
        if(dialog.open)return
        ++listing
        clearTimeout(searchTimer)
        reset()
    }
    choose.onclick=()=>{
        if(!current||choose.disabled||!candidate||!dialog.open)return
        $('path').value=candidate
        $('path').dispatchEvent(new Event('input'))
        dialog.close()
    }
}
