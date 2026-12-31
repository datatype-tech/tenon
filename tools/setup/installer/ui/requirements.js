import {$,t,api,message} from './text.js'

/** Explain individual SDK checks without interrupting an editor-only installation. */
export function requirements(machine,refresh){
    const win=machine.platform==='windows'
    const link=$('runtime-details')
    const scan=$('runtime-detect'),close=$('runtime-close')
    const result=$('runtime-result')
    const panel=$('runtime-panel')
    link.onclick=()=>{result.textContent='';panel.showModal()}
    close.onclick=()=>panel.close()
    panel.oncancel=e=>{if(scan.disabled)e.preventDefault()}
    scan.onclick=async()=>{
        scan.disabled=close.disabled=true
        scan.textContent=t('checkingSystem')
        result.textContent=''
        try{
            const previous=machine.available
            const next=await api('detect')
            Object.assign(machine,{minimum:null,missing:null},next)
            refresh(previous)
            result.textContent=t('checkedSystem')
        }catch(e){
            result.textContent=message(e.message)
        }finally{
            scan.disabled=close.disabled=false
            scan.textContent=t('refreshSystem')
        }
    }
    return ()=>{
        const noLinux=win&&!machine.available&&!machine.minimum
        const warnings=noLinux||!machine.available||machine.bidDisabled||
            !machine.glibc||Object.keys(machine.missing||{}).length>0
        link.classList.toggle('notice',warnings)
        scan.textContent=t(scan.disabled?'checkingSystem':'refreshSystem')
        link.textContent=t(warnings?'checkSystem':'systemDetails')
        const body=$('runtime-report')
        body.replaceChildren()
        function add(name,value,style){
            const el=document.createElement(name)
            el.textContent=value
            if(style)el.className=style
            body.append(el)
        }
        add('p',t(win?'runtimeWin':'runtimeLinux'))
        if(noLinux){
            add('strong',t('noWSL'),'notice')
            add('p',t('configureWSL'))
            return
        }
        const host=machine.glibc?'glibc '+machine.glibc:t('unverified')
        add('strong',(win?'WSL · ':'Linux · ')+host)
        for(const key of ['engine','bid']){
            const need=machine.minimum?.[key]
            const blocked=key==='bid'?machine.bidDisabled:!machine.available
            const missing=machine.missing?.[key]
            add('h3',t(key)+(key==='bid'?' '+machine.compiler:''))
            if(need)add('p',t('needsGlibc',need),blocked?'notice':'')
            if(key==='bid'){
                const version=machine.existing
                add('p',version?t('systemBid',version):t('missingBid'),machine.compatible?'tool-ready':'notice')
                if(machine.location)add('code',machine.location)
                if(machine.location||version){
                    const note=machine.bindings?'toolOK':machine.binder?'toolFailed':'noBinder'
                    add('p',t(note),machine.bindings?'tool-ready':'notice')
                    if(machine.binder)add('code',machine.binder)
                    if(machine.bindings)add('p',t(machine.typechecked?'checkOK':'checkFailed'),
                        machine.typechecked?'tool-ready':'notice')
                }
            }
            if(missing?.length){
                add('p',t('checkLibraries'),'notice')
                add('code',missing.join(' · '))
            }
        }
        add('p',t('hostTools'),'muted')
    }
}
