import {unpack} from './project-import.js'
import {icon} from './icons.js'

/** Transfer validated files in order. The local SDK checks the manifest and content separately. */
function stream(entries,text){
    const manifest=entries.map(file=>file.kind==='dir'?{path:file.path,size:0,directory:true}:
        {path:file.path,size:file.data.byteLength})
    const data=new TextEncoder().encode(JSON.stringify(manifest))
    if(data.length>4*1024*1024)throw Error(text('headerLimit'))
    const length=new DataView(new ArrayBuffer(4))
    length.setUint32(0,data.length,true)
    return new Blob([length,data,...entries.filter(f=>f.kind!=='dir').map(f=>f.data)],{type:'application/octet-stream'})
}

const key=path=>path.normalize().toLowerCase()
const invalid=name=>!name||new TextEncoder().encode(name).length>240||/[\\/:*?"<>|\u0000-\u001f]/.test(name)||name.startsWith('.')||name.endsWith('.')||
    /^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)

/** A suggested name is never authority to replace a directory, including one not shown by the browser. */
function suggest(file,exists){
    const stem=file.name.replace(/\.zip$/i,'').trim().slice(0,64)
    const base=invalid(stem)?'Tenon Project':stem
    let name=base
    for(let copy=2;exists(name);copy++)name=base+' '+copy
    return name
}

export function projectImport({ui,text,issue,open,reload,context}){
    const dialog=ui('import-dialog'),name=ui('import-name'),file=ui('archive')
    const close=ui('import-close'),cancel=ui('import-cancel'),submit=ui('import-submit')
    const status=ui('archive-size'),path=ui('import-path'),error=ui('import-error')
    let reading,body,saving=false,installed=''
    const exists=value=>context().model.items.some(item=>key(item.name)===key(value))

    function message(reason=''){
        error.hidden=!reason
        error.textContent=reason
    }
    function clear(){
        reading?.abort()
        body=null
        file.value=''
    }
    function validate(){
        const value=name.value.trim()
        const problem=invalid(value)?'invalid':exists(value)?'duplicate':null
        const target=context().model.display+'/'+value
        path.textContent=target
        path.title=target
        submit.disabled=!body||!!problem
        message(problem?text(problem):'')
    }
    function lock(active){
        saving=active
        close.disabled=cancel.disabled=active
        submit.disabled=name.disabled=active
        submit.firstElementChild.textContent=text(active?'importing':'importNow')
    }
    async function preview(archive){
        if(!context()||dialog.open)return
        issue()
        if(!archive||!archive.size||archive.size>128*1024**2)return issue(text('archiveLimit'))
        reading?.abort()
        reading=new AbortController()
        const {signal}=reading
        installed=''
        body=null
        lock(false)
        dialog.classList.remove('saved')
        ui('archive-icon').replaceChildren(icon('FileArchive',24))
        ui('archive-title').textContent=archive.name
        ui('import-title').textContent=text('importTitle')
        ui('import-info').textContent=text('trust')
        status.textContent=text('reading')
        cancel.textContent=text('cancel')
        name.value=suggest(archive,exists)
        validate()
        dialog.showModal()
        name.focus()
        name.select()
        try{
            const bytes=new Uint8Array(await archive.arrayBuffer())
            const entries=await unpack(bytes,context().lang,signal)
            if(signal.aborted)return
            body=stream(entries,text)
            const files=entries.filter(e=>e.kind!=='dir')
            const size=files.reduce((sum,row)=>sum+row.data.length,0)
            const amount=size<1024**2?Math.ceil(size/1024)+' KiB':(size/1024**2).toFixed(1)+' MiB'
            const scripts=files.filter(e=>e.kind==='script').length
            status.textContent=[files.length+text('files'),scripts+text(scripts===1?'script':'scripts'),amount].join(' · ')
            validate()
        }catch(e){
            if(signal.aborted)return
            body=null
            status.textContent=text('notProject')
            message(e.message)
        }
    }

    ui('import-form').onsubmit=async event=>{
        event.preventDefault()
        if(saving)return
        if(installed){
            const chosen=installed
            dialog.close()
            await open(chosen)
            return
        }
        if(!body||submit.disabled)return
        lock(true)
        try{
            const value=name.value.trim()
            const response=await fetch('import?'+new URLSearchParams({name:value}),{method:'POST',body})
            const result=await response.json()
            if(!response.ok||result.path!==value)
                throw Error(context().lang==='zh'&&result.error||text('uploadError'))
            installed=result.path
            body=null
            ui('search').value=''
            await reload()
            lock(false)
            dialog.classList.add('saved')
            ui('archive-icon').replaceChildren(icon('CircleCheck',24))
            ui('import-title').textContent=text('imported')
            ui('import-info').textContent=text('saved')
            cancel.textContent=text('done')
            submit.firstElementChild.textContent=text('openProject')
            name.disabled=true
            cancel.focus()
        }catch(e){
            lock(false)
            message(e instanceof TypeError?text('retry'):e.message)
        }
    }
    ui('import').onclick=()=>{if(context()){file.value='';file.click()}}
    file.onchange=()=>{if(file.files.length)preview(file.files[0])}
    close.onclick=cancel.onclick=()=>dialog.close()
    dialog.oncancel=e=>{if(saving)e.preventDefault()}
    dialog.onclose=()=>{if(!dialog.open)clear()}
    name.oninput=()=>{if(!saving&&!installed)validate()}
    addEventListener('dragover',event=>{
        if(event.dataTransfer.types.includes('Files'))event.preventDefault()
    })
    addEventListener('drop',event=>{
        const files=event.dataTransfer.files
        if(!files.length)return
        event.preventDefault()
        if(context()&&!dialog.open)preview(files.length===1?files[0]:null)
    })
}
